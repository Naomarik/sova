import { createEffect, createMemo, createSignal, For, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import type { ExtensionAsks, ExtensionReview, ExtensionRow } from "../../shared/extension-loader";
import type { EditorProps, FieldBinding } from "../../shared/settings-kit";
import { devPart, editsPart, onLabel, onPart, trustLabel, trustPart } from "../lib/extensions-parts";
import {
  countLine,
  EXT_CARDS_NOTE,
  EXT_CHANGED_LEAD,
  EXT_DEV_CHIP,
  EXT_DEV_LINE,
  EXT_DEV_TICK,
  EXT_EDITS_HINT,
  EXT_KEY_LINE,
  EXT_NO_MANAGER,
  EXT_NONE,
  EXT_PAGE_LINE,
  EXT_PICK_HINT,
  EXT_PICK_TITLE,
  EXT_READS_CHATS,
  EXT_RECORDS_SENDERS,
  EXT_TRUST,
  found,
  lastEditLine,
  modeLine,
  modeRuns,
  momentLines,
  placeLines,
  PLUS_ROWS_WORDS,
  rowActions,
  rowModesLine,
  rulesLine,
  runsLine,
  shadowedNote,
  stateTone,
  STATE_WORD,
  throughWords,
} from "../lib/extensions-settings";
import { removeQuestion, reviewTitle } from "../../shared/extension-questions";
import { createExtensionsScreen, type ExtensionsViewSource, type FolderAdd, type ReviewAdd } from "../lib/extensions-screen";
import { tildePath } from "../lib/format";
import { PAGE } from "../lib/settings-pages/extensions";
import { copyText, home } from "../lib/ui-state";
import { readingId, rowReading, SwitchRow } from "./form/rows";
import { ButtonRow, ConfirmOptions } from "./form/button-row";
import { PageView, type FormWords } from "./form/page";
import { FolderPicker } from "./FolderPicker";
import { Banner, Chip, CopyButton, trapFocus } from "./ui";
import "./ExtensionsSettings.css";

/** The words Extensions' banner says when the list can't be read (EXT-006). */
export const EXTENSIONS_WORDS: FormWords = { readFailed: "Couldn't read the extension list.", readUnchanged: "Nothing was changed." };


const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** The home folder the list answered with, else the app's. */
const homeOf = (source: ExtensionsViewSource): string | null => source.answer()?.home ?? home();

/** One row's state: the chip with the state's word and its parity mark (EXT-050…EXT-058). */
function StateChip(props: { state: ExtensionRow["state"] }) {
  return (
    <span data-item={`extensions.installed#${props.state}`}>
      <Chip tone={stateTone(props.state)}>{STATE_WORD[props.state]}</Chip>
    </span>
  );
}

/** The ids of the settings one card draws a switch of. */
type CardSettings = "extensions.installed" | "extensions.link-trust" | "extensions.edits" | "extensions.dev-mode";

/** One installed extension card (EXT-046…EXT-071): its name and folder, state, switches, toolbar and confirm. */
function Card(props: { source: ExtensionsViewSource; row: ExtensionRow; home: string | null; through?: string; now: number; part: EditorProps<CardSettings>["part"]; field: FieldBinding<unknown[]> }) {
  const r = () => props.row;
  const key = () => r().key;
  const ui = () => props.source.rowUi(key());
  const reading = () => rowReading(props.field);
  const describedBy = () => readingId(props.field) || undefined;
  const folder = () => tildePath(r().folder ?? "", props.home);

  const actions = () => rowActions(r().state, r());
  const busy = () => reading() || ui().busy === true;

  // The question stands in Remove's place: Remove goes while it is asked, focus moves to Keep, and comes back to Remove
  // once it is answered, unless the person has gone elsewhere.
  let opener: HTMLSpanElement | undefined;
  let keep: HTMLButtonElement | undefined;
  createEffect((asked: boolean) => {
    const asks = ui().confirm === true;
    if (asks !== asked)
      queueMicrotask(() => {
        const at = document.activeElement;
        if (asks ? opener?.contains(at) : opener?.isConnected && (at === null || at === document.body)) (asks ? keep : opener!.querySelector("button"))?.focus({ preventScroll: true });
      });
    return asks;
  }, false);

  return (
    <article class="exts-card" data-item="extensions.installed#row" aria-label={r().title}>
      <div class="exts-card-head">
        <div class="form-row-text">
          <p class="exts-card-name">
            <span>{r().title}</span>
            <StateChip state={r().state} />
            <Show when={r().dev?.on}>
              <span data-item="extensions.dev-mode#chip">
                <Chip tone="info">{EXT_DEV_CHIP}</Chip>
              </span>
            </Show>
          </p>
          <Show when={r().folder}>
            <p class="exts-card-path">
              <span class="text-mono">{folder()}</span>
              <CopyButton label="Copy Path" text={() => r().folder ?? ""} onCopy={(t) => copyText(t, "Path copied.")} />
            </p>
          </Show>
          <Show when={r().modes?.length}>
            <p class="field-hint" data-item="extensions.installed#modes">
              {rowModesLine(r().modes!)}
            </p>
          </Show>
          <Show when={r().line}>
            <p class={r().state === "not-usable" || r().state === "stopped" || r().state === "folder-not-found" ? "field-error" : "field-hint"} data-item="extensions.installed#status">
              {r().line}
            </p>
          </Show>
        </div>
        {/* Its label ("Turn on {title}") is for screen readers: the row already names the extension. */}
        <Show when={r().on !== undefined && !props.through}>
          <div class="form-row-control exts-card-on" data-item="extensions.installed">
            <SwitchRow field={props.part("extensions.installed", onPart(r()))} label={onLabel(r().title)} copy={{ hideLabel: true }} />
          </div>
        </Show>
      </div>
      <Show when={r().dev && !props.through}>
        <div class="exts-card-switch" data-item="extensions.dev-mode">
          <SwitchRow field={props.part("extensions.dev-mode", devPart(r()))} name={`Development mode for ${r().title}`} copy={{ hint: EXT_DEV_LINE }} />
        </div>
      </Show>
      <Show when={r().dev?.on && r().dev}>
        {(dev) => (
          <>
            <Show when={dev().line}>
              <p class="exts-card-dev" role="status" data-item="extensions.dev-mode#line">
                {dev().line}
              </p>
            </Show>
            <p class="field-hint" data-item="extensions.dev-mode#last-edit">
              {lastEditLine(dev().lastChange, props.now)}
            </p>
          </>
        )}
      </Show>
      <Show when={r().linkTrust !== undefined && !props.through}>
        <div class="exts-card-switch" data-item="extensions.link-trust">
          <SwitchRow
            field={props.part("extensions.link-trust", trustPart(r()))}
            label={trustLabel(r().title)}
            copy={{ hint: "It may then add or widen links to other computers, full access included, with no dialog." }}
          />
        </div>
      </Show>
      <Show when={r().edits !== undefined && !props.through}>
        <div class="exts-card-switch" data-item="extensions.edits">
          <SwitchRow field={props.part("extensions.edits", editsPart(r()))} copy={{ hint: EXT_EDITS_HINT }} />
        </div>
      </Show>
      <Show when={!props.through && actions().length}>
        <div class="form-actions" style={{ display: ui().confirm && actions().length === 1 ? "none" : undefined }}>
          <For each={actions()}>
            {(a) => (
              <Switch>
                <Match when={a === "review"}>
                  <ButtonRow action={props.source.reviewButton(r())} />
                </Match>
                <Match when={a === "start"}>
                  <ButtonRow action={props.source.startButton(r())} />
                </Match>
                <Match when={a === "restart"}>
                  <ButtonRow action={props.source.restartButton(r())} />
                </Match>
                <Match when={a === "log"}>
                  <ButtonRow action={props.source.logButton(r())} />
                </Match>
                <Match when={a === "choose-folder"}>
                  <ButtonRow action={props.source.chooseFolderButton(r())} />
                </Match>
                <Match when={a === "updates"}>
                  <ButtonRow action={props.source.updatesButton(r())} />
                </Match>
                <Match when={a === "remove"}>
                  <span ref={opener} style={{ display: ui().confirm ? "none" : "contents" }}>
                    <ButtonRow action={props.source.removeButton(r())} name={`Remove ${r().title}`} />
                  </span>
                </Match>
              </Switch>
            )}
          </For>
        </div>
      </Show>
      <Show when={!props.through && ui().confirm}>
        <div class="confirm" role="group" aria-label={`Remove ${r().title}`}>
          <p data-item="extensions.remove#confirm">{removeQuestion(r().title)}</p>
          <ConfirmOptions
            id="extensions.remove"
            options={ui().confirmOptions ?? []}
            values={ui().confirmChosen ?? {}}
            onChange={(opt, on) => props.source.setConfirmOption(key(), opt, on)}
            disabled={busy()}
          />
          <div class="confirm-actions">
            <ButtonRow action={props.source.confirmRemoveButton(key())} name={`Remove ${r().title}`} look="destructive" />
            <button ref={keep} type="button" class="button button-ghost" data-local="Keep" data-item="extensions.remove#keep" disabled={busy()} aria-describedby={describedBy()} onClick={() => props.source.replyConfirm(key(), false)}>
              Keep
            </button>
          </div>
        </div>
      </Show>
      <Show when={ui().log !== null && ui().log !== undefined}>
        <Show when={ui().log!.length} fallback={<p class="field-hint" data-item="extensions.installed#log-empty">Nothing in its log yet.</p>}>
          <pre class="exts-log" tabindex="0" aria-label={`Log for ${r().title}`}>
            {ui().log!.join("\n")}
          </pre>
        </Show>
      </Show>
      <Show when={ui().error}>
        {(message) => (
          <p class="field-error" role="alert" data-item="extensions.installed#action-failed">
            {sentence(message())}
          </p>
        )}
      </Show>
    </article>
  );
}

/** The "Choose the extension's folder" step (EXT-012…EXT-021): today's folder picker, inspected as it is browsed. */
function FolderStep(props: { source: ExtensionsViewSource }) {
  const at = () => props.source.add() as FolderAdd;
  const browsing = () => at().browsing !== false;
  const inspect = () => at().inspect ?? null;
  return (
    <section
      class="exts-flow"
      role="group"
      aria-label={EXT_PICK_TITLE}
      tabindex="-1"
      data-item="extensions.add#folder-keys"
      ref={(el) => trapFocus(el)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.source.closeAdd();
        }
      }}
    >
      <div class="form-head">
        <h3 class="form-title">{EXT_PICK_TITLE}</h3>
      </div>
      <p class="form-lead">{EXT_PICK_HINT}</p>
      <div class="form-stack">
        <Show
          when={browsing()}
          fallback={
            <div class="exts-picked">
              <p data-item="extensions.add#folder-nav">
                <span class="text-mono">{tildePath(at().picked ?? "", homeOf(props.source))}</span>
              </p>
              <div class="form-actions">
                <button
                  type="button"
                  class="button button-sm"
                  data-local="Choose Another Folder"
                  data-item="extensions.add#another-folder"
                  onClick={() => props.source.pickAnotherFolder()}
                >
                  Choose Another Folder
                </button>
              </div>
            </div>
          }
        >
          <div data-item="extensions.add#folder">
            <div data-item="extensions.add#folder-nav">
              <div data-item="extensions.add#folder-loading">
                <div data-item="extensions.add#folder-nav-keys">
                  <FolderPicker
                    start={at().picked ?? ""}
                    recents={[]}
                    mark="extensions.add#folder-loading"
                    onPick={(path) => void props.source.inspectFolder(path)}
                    onClose={() => props.source.closePicker()}
                  />
                </div>
              </div>
            </div>
          </div>
        </Show>
        <div aria-live="polite">
          <Switch>
            <Match when={inspect()?.state === "ok"}>
              <p class="field-hint" data-item="extensions.add#found">
                {found((inspect() as { state: "ok"; review: ExtensionReview }).review.title)}
              </p>
            </Match>
            <Match when={inspect()?.state === "error"}>
              <p class="field-error" data-item="extensions.add#not-usable">
                {(inspect() as { state: "error"; reason: string }).reason}
              </p>
            </Match>
          </Switch>
        </div>
        <div class="form-actions">
          <ButtonRow action={props.source.folderReviewButton} look="primary" />
          <button type="button" class="button button-ghost" data-local="Cancel" data-item="extensions.add#cancel" onClick={() => props.source.closeAdd()}>
            Cancel
          </button>
        </div>
      </div>
    </section>
  );
}

/** One row of the review's capability list, drawn only when the extension asks for it (EXT-028…EXT-041). */
function AskRow(props: { part: string; term: string; children: JSX.Element }) {
  return (
    <div class="form-row form-row-fact" data-item={`extensions.approve#${props.part}`}>
      <dt class="form-row-text">
        <span class="form-row-label">{props.term}</span>
      </dt>
      <dd class="form-row-control">
        <div class="form-row-value">{props.children}</div>
      </dd>
    </div>
  );
}

/** What the review's own button also does, when ticked. */
const DEV_OPTION = [{ key: "dev-mode", label: EXT_DEV_TICK, default: false }];

/** The approval/review view (EXT-022…EXT-045): what the extension is and asks for, before anything runs. */
function ReviewStep(props: { source: ExtensionsViewSource }) {
  const at = () => props.source.add() as ReviewAdd;
  const r = () => at().review;
  const a = (): ExtensionAsks => r().asks;
  const places = () => placeLines(a().screens);
  const moments = () => momentLines(a().moments);
  const heading = () => reviewTitle(at().mode, r().title);
  const confirmMark = () => (at().mode === "approve" ? "extensions.approve#confirm" : at().mode === "folder" ? "extensions.choose-folder#confirm" : "extensions.add#confirm");
  return (
    <section
      class="exts-flow"
      role="group"
      aria-label={heading()}
      tabindex="-1"
      data-item="extensions.approve#review-keys"
      ref={(el) => trapFocus(el)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.source.closeAdd();
        }
      }}
    >
      <div class="form-head">
        <h3 class="form-title" data-item={confirmMark()}>
          {heading()}
        </h3>
      </div>
      <Show when={at().changed}>
        <p class="form-lead" data-item="extensions.approve#changed">
          {EXT_CHANGED_LEAD}
        </p>
      </Show>
      <div class="form-stack">
        <div class="form-stack" data-item="extensions.approve#description">
          <Show when={r().description}>
            <p>{r().description}</p>
          </Show>
          <dl class="form-list exts-asks">
            <Show when={r().folder}>
              {(f) => (
                <AskRow part="folder" term="Folder">
                  <span class="text-mono">{tildePath(f(), homeOf(props.source))}</span>
                </AskRow>
              )}
            </Show>
            <Show when={a().program}>
              {(p) => (
                <AskRow part="runs" term="It runs">
                  <span class="text-mono">{runsLine(p())}</span>
                </AskRow>
              )}
            </Show>
            <Show when={a().page}>
              <AskRow part="page" term="Its page">
                {EXT_PAGE_LINE}
              </AskRow>
            </Show>
            <Show when={a().key}>
              <AskRow part="key" term="Its key">
                {EXT_KEY_LINE}
              </AskRow>
            </Show>
            <Show when={a().cards?.length}>
              <AskRow part="cards" term="Cards">
                {a().cards!.join(", ")}
              </AskRow>
            </Show>
            <Show when={a().drawings?.length}>
              <AskRow part="drawings" term="Drawings">
                {a().drawings!.join(", ")}
              </AskRow>
            </Show>
            <Show when={a().commands?.length}>
              <AskRow part="commands" term="Commands">
                {a().commands!.join(", ")}
                <Show when={a().plusMenu}>
                  <div>{PLUS_ROWS_WORDS}</div>
                </Show>
              </AskRow>
            </Show>
            <Show when={a().overseer?.length}>
              <AskRow part="overseer" term="Overseer">
                {a().overseer!.join(", ")}
              </AskRow>
            </Show>
            <Show when={places().length}>
              <AskRow part="places" term="Places">
                <For each={places()}>{(l) => <div>{l}</div>}</For>
              </AskRow>
            </Show>
            <Show when={a().modes?.length}>
              <AskRow part="modes" term="Modes">
                <For each={a().modes}>
                  {(m) => (
                    <div class="exts-mode">
                      <div>{modeLine(m)}</div>
                      <For each={modeRuns(m)}>
                        {(x) => (
                          <div>
                            {x.name}: <span class="text-mono">{x.command}</span>
                          </div>
                        )}
                      </For>
                      <Show when={m.shadowed}>
                        <div>{shadowedNote(m.id)}</div>
                      </Show>
                    </div>
                  )}
                </For>
              </AskRow>
            </Show>
            <Show when={a().readsChats}>
              <AskRow part="chats" term="Chats">
                {EXT_READS_CHATS}
              </AskRow>
            </Show>
            <Show when={a().records?.includes("senders")}>
              <AskRow part="records" term="Records">
                {EXT_RECORDS_SENDERS}
              </AskRow>
            </Show>
            <Show when={moments().length}>
              <AskRow part="asks" term="Sova asks it">
                <For each={moments()}>{(l) => <div>{l}</div>}</For>
              </AskRow>
            </Show>
            <Show when={r().needs}>
              {(needs) => (
                <AskRow part="rules" term="Rules">
                  {rulesLine(needs(), r().has)}
                </AskRow>
              )}
            </Show>
            <Show when={r().leftOut.length}>
              <AskRow part="left-out" term="Left out">
                <For each={r().leftOut}>{(l) => <div>{l}</div>}</For>
              </AskRow>
            </Show>
          </dl>
        </div>
        <Show when={r().noServiceManager}>
          <p class="field-hint" data-item="extensions.approve#no-service-manager">
            {EXT_NO_MANAGER}
          </p>
        </Show>
        <Show when={at().mode !== "folder"}>
          <ConfirmOptions id="extensions.approve" options={DEV_OPTION} values={{ "dev-mode": at().dev === true }} onChange={(_, on) => props.source.setReviewDev(on)} hints={{ "dev-mode": EXT_DEV_LINE }} />
        </Show>
        <p>{EXT_TRUST}</p>
        <Show when={props.source.flowError()}>
          {(message) => (
            <p class="field-error" role="alert" data-item="extensions.approve#failed">
              {message()}
            </p>
          )}
        </Show>
        <div class="form-actions">
          <Show when={at().mode === "install"} fallback={<ButtonRow action={props.source.approveButton} look="primary" />}>
            <ButtonRow action={props.source.installButton} look="primary" />
          </Show>
          <button type="button" class="button button-ghost" data-local="Cancel" data-item="extensions.approve#cancel" onClick={() => props.source.closeAdd()}>
            Cancel
          </button>
        </div>
      </div>
    </section>
  );
}

/** Add Extension, at the end of the installed list's head; away while its flow is open. */
function AddButton(props: { source: ExtensionsViewSource }) {
  return (
    <Show when={props.source.add().step === "closed"}>
      <div class="form-actions">
        <ButtonRow action={props.source.addStart} />
      </div>
    </Show>
  );
}

/** The page's first section: the inline add flow, nothing while it is closed. */
function AddView(props: { source: ExtensionsViewSource }) {
  const add = () => props.source.add();
  return (
    <Switch>
      <Match when={add().step === "folder"}>
        <FolderStep source={props.source} />
      </Match>
      <Match when={add().step === "review"}>
        <ReviewStep source={props.source} />
      </Match>
    </Switch>
  );
}

/** The installed section's lead (when it applies) and standing lines: review failure, through another computer, empty state. */
function InstalledTop(props: { source: ExtensionsViewSource }) {
  const info = () => props.source.answer();
  return (
    <>
      {/* The section's lead: first, so it stands by its title. */}
      <Show when={info()?.rows.some((r) => r.hasCards)}>
        <p class="form-lead" data-item="extensions.installed#when-it-applies">
          {EXT_CARDS_NOTE}
        </p>
      </Show>
      <Show when={props.source.rowError()}>
        {(reason) => (
          <div data-item="extensions.add#review-failed">
            <Banner tone="error" title={reason()} />
          </div>
        )}
      </Show>
      <Show when={info()?.through}>
        {(computer) => (
          <div data-item="extensions.installed#other-computer">
            <Banner tone="info" title={throughWords(computer())} />
          </div>
        )}
      </Show>
      <Show when={info() && info()!.rows.length === 0}>
        <p class="form-empty" data-item="frame:extensions#empty">
          {EXT_NONE}
        </p>
      </Show>
    </>
  );
}

/** The peers' extensions: their names, the computer they came from, and Not Installed Here (EXT-011). */
function OtherComputers(props: { source: ExtensionsViewSource }) {
  const others = () => props.source.answer()?.others ?? [];
  return (
    <Show when={others().length}>
      <div data-item="extensions.installed#other-computers">
        <div class="form-head">
          <h3 class="form-title">On Other Computers</h3>
        </div>
        <ul class="form-list exts-others">
          <For each={others()}>
            {(o) => (
              <li class="form-row form-row-short">
                <span class="form-row-text">
                  <span class="form-row-label">{o.title}</span>
                  <Show when={o.from}>
                    <span class="form-row-hint">From {o.from}</span>
                  </Show>
                </span>
                <span class="form-row-control">
                  <Chip>Not Installed Here</Chip>
                </span>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  );
}

/** The installed cards (gate G3): one card per row over the composites' part bindings. */
function InstalledEditor(props: { source: ExtensionsViewSource } & EditorProps<CardSettings>) {
  const p = props;
  const field = p.fields["extensions.installed"];
  const info = () => p.source.answer();
  const rows = () => info()?.rows ?? [];
  const homeOf = () => info()?.home ?? home();
  const busy = () => rowReading(field) || rowReading(p.fields["extensions.link-trust"]) || rowReading(p.fields["extensions.edits"]);
  // One card per extension, kept while it is listed: a new state, or an edit in Development mode, never takes the
  // focus, an open question or a log's place away.
  const keys = createMemo(() => rows().map((r) => r.key), [] as string[], { equals: (a, b) => a.length === b.length && a.every((k, i) => k === b[i]) });
  // "Last edit 5m ago": told anew while one is in Development mode.
  const [now, setNow] = createSignal(Date.now());
  createEffect(() => {
    if (!rows().some((r) => r.dev?.on)) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    onCleanup(() => clearInterval(timer));
  });
  return (
    <div role="group" data-item="extensions.installed" aria-labelledby="exts-installed-name" aria-busy={busy() ? "true" : undefined}>
      <span class="visually-hidden" id="exts-installed-name">Turn on</span>
      <div class="form-stack" role="group" data-item="extensions.link-trust" aria-labelledby="exts-link-trust-name" aria-busy={busy() ? "true" : undefined}>
        <span class="visually-hidden" id="exts-link-trust-name">Let it link computers without asking</span>
        <div class="form-stack" role="group" data-item="extensions.edits" aria-labelledby="exts-edits-name" aria-busy={busy() ? "true" : undefined}>
          <span class="visually-hidden" id="exts-edits-name">Let it refuse edits</span>
          <Show when={info()}>
            <Show when={rows().length}>
              <p class="exts-count" role="status">
                {countLine(rows())}
              </p>
              <div class="form-list">
                <For each={keys()}>
                  {(key) => {
                    const row = createMemo<ExtensionRow>((was) => rows().find((r) => r.key === key) ?? was, rows().find((r) => r.key === key)!);
                    return <Card source={props.source} row={row()} home={homeOf()} through={info()?.through} now={now()} part={p.part} field={field} />;
                  }}
                </For>
              </div>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
}

/** Extensions' own parts that save nothing, by the page's view names, over the source they draw. */
export function makeExtensionsViews(source: ExtensionsViewSource): Readonly<Record<string, () => JSX.Element>> {
  return {
    add: () => <AddView source={source} />,
    "add-button": () => <AddButton source={source} />,
    "installed-top": () => <InstalledTop source={source} />,
    "other-computers": () => <OtherComputers source={source} />,
  };
}

/** Extensions' bespoke editor, by the page's editor name, over the source it draws. */
export function makeExtensionsEditors(source: ExtensionsViewSource) {
  return {
    installed: (p: EditorProps<CardSettings>) => <InstalledEditor source={source} {...p} />,
  };
}

/**
 * Settings → Extensions (§app.settings-dialog/extensions): this computer's extensions. Drawn by the Settings kit from
 * its page (src/lib/settings-pages/extensions.ts) over its one immediate form (settings-forms/extensions.ts), so its
 * switches per card are parts of the composites, over field bindings. The live wiring (actions, the add flow's
 * inspection, removal, restart, log, list refresh, announcements and the screen's open/leave lifecycle) is one
 * DOM-free assembly (src/lib/extensions-screen.ts createExtensionsScreen), which takes Sova's own calls by default
 * and a test's stand-ins instead; the component only renders PageView over it.
 */
export function ExtensionsSettingsSection(props: { onOpenServer?: () => void } = {}) {
  const { form, source } = createExtensionsScreen({ onOpenServer: props.onOpenServer });
  return <PageView page={PAGE} forms={[form]} words={EXTENSIONS_WORDS} views={makeExtensionsViews(source)} editors={makeExtensionsEditors(source)} />;
}
