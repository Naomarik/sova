import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { SearchSettingsInfo } from "../../shared/protocol";
import type { ActionBinding, SaveOutcome } from "../../shared/settings-kit";
import { SEARCH } from "../../shared/settings/search";
import { getSearchSettings } from "../lib/api";
import { createPoll } from "../lib/poll";
import type { SearchSnapshot, SearchViewSource } from "../lib/search-screen";
import {
  canRetry,
  engineLine,
  enginePart,
  helperChip,
  localChip,
  localLine,
  localPart,
  overallReading,
  READ_ONLY_SCOPE,
  settling,
  sourceChip,
  startFailure,
  switchedAnnouncement,
  tallyLine,
  type ChipTone,
} from "../lib/search-settings";
import { SEARCH_SNAPSHOTS } from "../lib/search-states";
import { createAction } from "../lib/settings-kit/actions";
import { plainCells } from "../lib/settings-kit/cells";
import { createForm } from "../lib/settings-kit/form";
import { route, type RouteAnswer } from "../lib/settings-kit/http";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { SEARCH_FORM } from "../lib/settings-forms/search";
import { PAGE } from "../lib/settings-pages/search";
import { announce, copyText } from "../lib/ui-state";
import { ButtonRow } from "./form/rows";
import { PageView, type FormWords } from "./form/page";
import "./SearchSettings.css";

/** How often the tab reads again while nothing moves, and while Sova builds or starts the service. */
const SEARCH_POLL_MS = 5000;
const SETTLING_MS = 1500;
const START_PATH = "/api/settings/search/local/start";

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

/** J's summary box: the overall reading word and its consequence, built from the sources only. */
function SummaryText(props: { source: SearchViewSource }) {
  const reading = () => {
    const info = props.source.info();
    return info ? overallReading(info) : null;
  };
  return (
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
  );
}

/** The local service's own labelled state chip and line, the live region that announces it, and the switch's failure line. */
function LocalState(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => {
        const local = () => it().local;
        return (
          <div class="search-local-state">
            <div class="search-local-status" role="status" aria-live="polite" data-item="search.local-service#announce">
              <Chip tone={localChip(local()).tone} word={localChip(local()).word} part={`search.local-service#${localPart(local())}`} testid="search-local-chip" />
              <span class="search-local-line">{localLine(local())}</span>
            </div>
            <Show when={props.source.formError()}>
              {(err) => (
                <p class="field-error" role="alert" data-item="search.local-service#failed">
                  {err().message}
                </p>
              )}
            </Show>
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
        <div class="field row-fact search-engine" data-item="search.engine">
          <span class="field-label">{SEARCH["search.engine"].label}</span>
          <span class="fact-value" data-item={`search.engine#${enginePart(it().local)}`}>
            {engineLine(it().local)}
          </span>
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

/** One fact row of Sources or Helper programs: name and meta left, status chip right, the reason under. */
function FactList(props: { heading: string; titleId: string; part: string; children: JSX.Element }) {
  return (
    <>
      <div class="sec-head">
        <h3 class="sec-title" id={props.titleId} tabindex="-1">
          {props.heading}
        </h3>
        <span class="sec-scope scope">
          {READ_ONLY_SCOPE}
        </span>
      </div>
      <ul class="search-facts" data-item={props.part} aria-labelledby={props.titleId}>
        {props.children}
      </ul>
    </>
  );
}

function Sources(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <FactList heading={`${SEARCH["search.sources"].label} · ${it().sources.length}`} titleId="settings-search-sources-title" part="search.sources">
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
        <FactList heading={`${SEARCH["search.helpers"].label} · ${it().helpers.length}`} titleId="settings-search-helpers-title" part="search.helpers">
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

/** Copy Path: copies the settings file path and turns its word for a moment (J-150). */
function CopyPath(props: { path: string; copy: (text: string) => Promise<boolean> }) {
  const [copied, setCopied] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  return (
    <button
      type="button"
      class="button button-sm button-ghost search-copy-path"
      onClick={async () => {
        if (await props.copy(props.path)) {
          setCopied(true);
          clearTimeout(timer);
          timer = setTimeout(() => setCopied(false), 1500);
        }
      }}
    >
      {copied() ? "Copied" : "Copy Path"}
    </button>
  );
}

/** Stored in: the settings file path the screen shows, with Copy Path beside it (J-150). */
function StoredIn(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <>
          <div class="sec-head">
            <h3 class="sec-title" id="settings-search-stored-in-title" tabindex="-1">
              Stored in
            </h3>
            <span class="sec-scope scope">
              {READ_ONLY_SCOPE}
            </span>
          </div>
          <div class="search-stored-in" data-item="frame:search#stored-in">
            <span class="search-path text-mono">{it().file}</span>
            <CopyPath path={it().file} copy={props.source.copy} />
          </div>
        </>
      )}
    </Show>
  );
}

/** The screen's own parts that save nothing, by the page's view names, over one source of standing. */
export function makeSearchViews(source: SearchViewSource): Readonly<Record<string, () => JSX.Element>> {
  return {
    summary: () => <SummaryText source={source} />,
    "local-state": () => <LocalState source={source} />,
    engine: () => <Engine source={source} />,
    foot: () => <Foot source={source} />,
    sources: () => <Sources source={source} />,
    helpers: () => <Helpers source={source} />,
    "stored-in": () => <StoredIn source={source} />,
  };
}

const NO_TRANSPORT = async (): Promise<Response> => {
  throw new Error("search snapshot: no transport (a named state reads its snapshot)");
};

/** A static source for a named state (rule R1's per-state render, and the screen's own render tests). */
export function snapshotSource(snapshot: SearchSnapshot): SearchViewSource {
  const action = createAction(
    SEARCH["search.start"],
    async () => (snapshot.startError ? { status: "failed", message: snapshot.startError, partial: false } : { status: "saved", notes: [] }),
    NO_TRANSPORT,
    plainCells,
    { disabled: () => (snapshot.saving ? "Saving…" : null) },
  );
  if (snapshot.startError) void action.press(async () => true);
  return {
    info: () => snapshot.info,
    formError: () => (snapshot.formError ? { message: snapshot.formError, partial: false, setting: "search.local-service" } : null),
    action,
    copy: async () => true,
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
  const poll = createPoll<SearchSettingsInfo>(getSearchSettings, SEARCH_POLL_MS);
  const form = createForm(SEARCH_FORM, pageTransport, solidCells);
  const field = form.field("search.local-service");

  onMount(() => void form.load());

  // Look again soon while Sova is working on the service (a timer, not an effect on the data: an unchanged answer
  // changes no field, so an effect would never fire again).
  const fast = setInterval(() => {
    if (!document.hidden && settling(poll.data())) poll.refetch();
  }, SETTLING_MS);
  onCleanup(() => clearInterval(fast));

  // A saved switch change announces itself as today's screen did and refreshes the standing.
  let previous: boolean | undefined;
  createEffect(() => {
    const saved = field.saved();
    if (saved === undefined) return;
    if (previous !== undefined && saved !== previous) {
      announce(switchedAnnouncement(saved));
      poll.refetch();
    }
    previous = saved;
  });

  // A standing read elsewhere (another tab, the command line) reaches the switch while the form holds no edit.
  let followed: SearchSettingsInfo | undefined;
  createEffect(() => {
    const d = poll.data();
    if (!d || followed === d) return;
    const saved = field.saved();
    if (saved === undefined || form.saving() || field.dirty() || saved === d.settings.localService) return;
    followed = d;
    void form.load();
  });

  const action = createAction(
    SEARCH["search.start"],
    async (t): Promise<SaveOutcome> => {
      const a: RouteAnswer<SearchSettingsInfo> = await route<SearchSettingsInfo>(t, START_PATH, { method: "POST" });
      if (!a.ok) return { status: a.outcome === "refused" ? "refused" : "failed", message: startFailure(a.message), partial: false };
      poll.set(a.body);
      return { status: "saved", notes: [] };
    },
    pageTransport,
    solidCells,
    { disabled: () => (!form.loaded() ? "Not read yet." : form.saving() ? "Saving…" : null) },
  );

  const source: SearchViewSource = {
    info: poll.data,
    formError: () => {
      const err = form.error();
      return err && (!err.setting || err.setting === "search.local-service") ? err : null;
    },
    action,
    copy: (text) => copyText(text, "Path copied."),
  };
  const views = makeSearchViews(source);

  return (
    <div class="search-screen">
      <PageView page={PAGE} forms={[form]} words={SEARCH_WORDS} views={views} />
    </div>
  );
}

/** The screen's named states (rule R1's per-state render): one snapshot per state a parity item shows in. */
export const SEARCH_STATES = SEARCH_SNAPSHOTS;

/** Views for the screen's default (off) state, as the R1 generator takes them until its per-state hook is wired. */
export const SEARCH_VIEWS = makeSearchViews(snapshotSource(SEARCH_SNAPSHOTS.off!));
