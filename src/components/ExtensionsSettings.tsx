import { createEffect, createMemo, For, Match, on, onCleanup, onMount, Show, Switch, type JSX } from "solid-js";
import type { ExtensionAsks, ExtensionReview, ExtensionRow, ExtensionsInstalled } from "../../shared/extension-loader";
import type { ActionBinding, EditorProps, FieldBinding } from "../../shared/settings-kit";
import { EXTENSIONS } from "../../shared/settings/extensions";
import { getExtensionsInstalled, getUpdates } from "../lib/api";
import { onPart, trustPart } from "../lib/extensions-parts";
import {
  countLine,
  EXT_CARDS_NOTE,
  EXT_CHANGED_LEAD,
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
  onToast,
  placeLines,
  rowActions,
  rulesLine,
  runsLine,
  stateTone,
  STATE_WORD,
  throughWords,
} from "../lib/extensions-settings";
import { removeQuestion, reviewTitle } from "../../shared/extension-questions";
import { createExtensionsLive, type ExtensionsViewSource, type FolderAdd, type ReviewAdd } from "../lib/extensions-screen";
import { createAction } from "../lib/settings-kit/actions";
import { tildePath } from "../lib/format";
import { ensureHome } from "../lib/home-folder";
import { same } from "../lib/settings-kit/form";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { installedEntries, installedValueOf, trustValueOf } from "../lib/settings-forms/extensions";
import { PAGE } from "../lib/settings-pages/extensions";
import { announce, copyText, home, toast } from "../lib/ui-state";
import { extensionListChanged } from "../lib/extension-list-refresh";
import { ButtonRow, readingId, rowReading, SwitchRow } from "./form/rows";
import { PageView, type FormWords } from "./form/page";
import { FolderPicker } from "./FolderPicker";
import { Banner, Chip, CopyButton, trapFocus } from "./ui";
import "./ExtensionsSettings.css";

/** The words Extensions' banner says when the list can't be read (EXT-006). */
export const EXTENSIONS_WORDS: FormWords = { readFailed: "Couldn't read the extension list.", readUnchanged: "Nothing was changed." };

/**
 * The page's button items for the two actions the review panel draws inside the add view (extensions.add "Install
 * and Turn On", extensions.approve "Approve"): hidden here so the page places their declarations in the
 * add-extension section for the find box without drawing a second button beside the panel's own.
 */
const pageButton = (decl: typeof EXTENSIONS["extensions.add"] | typeof EXTENSIONS["extensions.approve"]): ActionBinding =>
  createAction(decl, async () => ({ status: "saved", notes: [] }), pageTransport, solidCells, { hidden: () => true, question: () => reviewTitle("install", "") });
export const EXTENSIONS_ACTIONS: Readonly<Record<string, ActionBinding>> = {
  "extensions.add": pageButton(EXTENSIONS["extensions.add"]),
  "extensions.approve": pageButton(EXTENSIONS["extensions.approve"]),
};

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

/** What a row offers beside its switch, in its order, and which one is emphasised (rulings: the one that fixes the state). */
const emphasised = (state: ExtensionRow["state"]): string | null => {
  switch (state) {
    case "not-usable":
    case "off":
      return "remove";
    case "folder-not-found":
      return "choose-folder";
    case "needs-newer":
      return "updates";
    case "waiting":
    case "changed":
      return "review";
    case "stopped":
      return "start";
    default:
      return null;
  }
};

/** One installed extension card (EXT-046…EXT-071): its name and folder, state, two switches, toolbar and confirm. */
function Card(props: { source: ExtensionsViewSource; row: ExtensionRow; home: string | null; through?: string; part: EditorProps<"extensions.installed" | "extensions.link-trust">["part"]; field: FieldBinding<unknown[]> }) {
  const r = () => props.row;
  const key = () => r().key;
  const ui = () => props.source.rowUi(key());
  const reading = () => rowReading(props.field);
  const describedBy = () => readingId(props.field) || undefined;
  const folder = () => tildePath(r().folder ?? "", props.home);

  const buttonClass = (name: string) => `button button-sm${emphasised(r().state) === name && name !== "remove" ? " button-primary" : ""}${name === "remove" ? " button-destructive" : ""}`;
  const busy = () => reading() || ui().busy === true;

  return (
    <article class="exts-card" data-item="extensions.installed#row" aria-label={r().title}>
      <div class="exts-card-top">
        <div class="exts-card-id">
          <p class="exts-card-name">
            <span>{r().title}</span>
            <StateChip state={r().state} />
          </p>
          <Show when={r().folder}>
            <p class="exts-card-path">
              <span class="text-mono">{folder()}</span>
              <CopyButton label="Copy Path" text={() => r().folder ?? ""} onCopy={(t) => copyText(t, "Path copied.")} />
            </p>
          </Show>
        </div>
      </div>
      <Show when={r().line}>
        <p class={r().state === "not-usable" || r().state === "stopped" || r().state === "folder-not-found" ? "field-error exts-card-status" : "field-hint exts-card-status"} data-item="extensions.installed#status">
          {r().line}
        </p>
      </Show>
      <Show when={r().on !== undefined && !props.through}>
        <div class="exts-card-switch" data-item="extensions.installed">
          <SwitchRow field={props.part("extensions.installed", onPart(r()))} />
        </div>
      </Show>
      <Show when={r().linkTrust !== undefined && !props.through}>
        <div class="exts-card-switch" data-item="extensions.link-trust">
          <SwitchRow
            field={props.part("extensions.link-trust", trustPart(r()))}
            copy={{ hint: "It may then add or widen links to other computers, full access included, with no dialog." }}
          />
        </div>
      </Show>
      <Show when={!props.through && rowActions(r().state, r()).length}>
        <div class="exts-actions item-bar">
          <For each={rowActions(r().state, r())}>
            {(a) => (
              <>
                <Show when={a === "review"}>
                  <button type="button" class={buttonClass("review")} data-item="extensions.approve#open" disabled={busy()} aria-describedby={describedBy()} onClick={() => void props.source.pressReview(r())}>
                    Review
                  </button>
                </Show>
                <Show when={a === "start"}>
                  <button type="button" class={buttonClass("start")} data-item="extensions.program" disabled={busy()} aria-describedby={describedBy()} onClick={() => void props.source.pressStart(r())}>
                    Start
                  </button>
                </Show>
                <Show when={a === "restart"}>
                  <button type="button" class={buttonClass("restart")} data-item="extensions.program#restart" disabled={busy()} aria-describedby={describedBy()} onClick={() => void props.source.pressRestart(r())}>
                    Restart Program
                  </button>
                </Show>
                <Show when={a === "log"}>
                  <button type="button" class="button button-sm button-ghost" data-item="extensions.installed#log" aria-expanded={ui().log !== null && ui().log !== undefined} disabled={reading()} aria-describedby={describedBy()} onClick={() => void props.source.toggleLog(r())}>
                    View Log
                  </button>
                </Show>
                <Show when={a === "choose-folder"}>
                  <button type="button" class={buttonClass("choose-folder")} data-item="extensions.choose-folder" disabled={busy()} aria-describedby={describedBy()} onClick={() => void props.source.pressChooseFolder(r())}>
                    Choose Folder
                  </button>
                </Show>
                <Show when={a === "updates"}>
                  <button
                    type="button"
                    class={buttonClass("updates")}
                    data-item="extensions.installed#restart-sova"
                    disabled={busy()}
                    aria-describedby={describedBy()}
                    onClick={() => void props.source.pressUpdates(r())}
                  >
                    {props.source.restartAvailable() ? "Restart Sova" : "Open Updates"}
                  </button>
                </Show>
                <Show when={a === "remove"}>
                  <button type="button" class={buttonClass("remove")} data-item="extensions.remove" disabled={busy()} aria-describedby={describedBy()} aria-expanded={ui().confirm === true} onClick={() => void props.source.pressRemove(r())}>
                    Remove
                  </button>
                </Show>
              </>
            )}
          </For>
        </div>
      </Show>
      <Show when={!props.through && ui().confirm}>
        <div class="confirm exts-confirm" role="group" aria-label={`Remove ${r().title}`}>
          <p class="mcp-line" data-item="extensions.remove#confirm">
            {removeQuestion(r().title)}
          </p>
          <span class="button-row">
            <button type="button" class="button button-sm button-destructive" data-item="extensions.remove#confirm-button" disabled={busy()} aria-describedby={describedBy()} onClick={() => props.source.replyConfirm(key(), true)}>
              Remove
            </button>
            <button type="button" class="button button-sm button-ghost" data-item="extensions.remove#keep" disabled={busy()} aria-describedby={describedBy()} onClick={() => props.source.replyConfirm(key(), false)}>
              Keep
            </button>
          </span>
        </div>
      </Show>
      <Show when={ui().log !== null && ui().log !== undefined}>
        <div class="exts-log-box">
          <Show when={ui().log!.length} fallback={<p class="field-hint" data-item="extensions.installed#log-empty">Nothing in its log yet.</p>}>
            <pre class="exts-log text-mono" tabindex="0" aria-label={`Log for ${r().title}`}>
              {ui().log!.join("\n")}
            </pre>
          </Show>
        </div>
      </Show>
      <Show when={ui().error}>
        {(message) => (
          <p class="field-error exts-card-status" role="alert" data-item="extensions.installed#action-failed">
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
  const ready = () => inspect()?.state === "ok";
  return (
    <section
      class="exts-flow exts-folder-flow"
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
      <h3 class="sec-title">{EXT_PICK_TITLE}</h3>
      <p class="field-hint">{EXT_PICK_HINT}</p>
      <Show
        when={browsing()}
        fallback={
          <div class="stack-2">
            <p class="field-hint" data-item="extensions.add#folder-nav">
              <span class="text-mono">{tildePath(at().picked ?? "", homeOf(props.source))}</span>
            </p>
            <div>
              <button
                type="button"
                class="button button-sm"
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
      <div class="confirm-actions">
        <button type="button" class="button button-ghost" data-item="extensions.add#cancel" onClick={() => props.source.closeAdd()}>
          Cancel
        </button>
        <button type="button" class="button button-primary" data-item="extensions.add#review" disabled={!ready()} onClick={() => props.source.openReview()}>
          Review
        </button>
      </div>
    </section>
  );
}

/** One row of the review's capability list, drawn only when the extension asks for it (EXT-028…EXT-041). */
function AskRow(props: { part: string; term: string; children: JSX.Element }) {
  return (
    <div data-item={`extensions.approve#${props.part}`}>
      <dt>{props.term}</dt>
      <dd>{props.children}</dd>
    </div>
  );
}

/** The approval/review view (EXT-022…EXT-045): what the extension is and asks for, before anything runs. */
function ReviewStep(props: { source: ExtensionsViewSource }) {
  const at = () => props.source.add() as ReviewAdd;
  const r = () => at().review;
  const a = (): ExtensionAsks => r().asks;
  const places = () => placeLines(a().screens);
  const heading = () => reviewTitle(at().mode, r().title);
  const confirmMark = () => (at().mode === "approve" ? "extensions.approve#confirm" : at().mode === "folder" ? "extensions.choose-folder#confirm" : "extensions.add#confirm");
  const primaryLabel = () => (at().mode === "install" ? "Install and Turn On" : "Approve");
  const primaryMark = () => (at().mode === "install" ? "extensions.add" : "extensions.approve");
  const busy = () => props.source.reviewBusy();
  return (
    <section
      class="exts-flow exts-review"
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
      <h3 class="sec-title" data-item={confirmMark()}>
        {heading()}
      </h3>
      <Show when={at().changed}>
        <p class="field-hint" data-item="extensions.approve#changed">
          {EXT_CHANGED_LEAD}
        </p>
      </Show>
      <div data-item="extensions.approve#description">
        <Show when={r().description}>
          <p class="mcp-line">{r().description}</p>
        </Show>
        <dl class="exts-review">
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
            </AskRow>
          </Show>
          <Show when={a().overseer?.length}>
            <AskRow part="overseer" term="Overseer">
              {a().overseer!.join(", ")}
            </AskRow>
          </Show>
          <Show when={places().length}>
            <AskRow part="places" term="Places">
              <For each={places()}>{(l) => <span class="exts-place-line">{l}</span>}</For>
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
          <Show when={r().needs}>
            {(needs) => (
              <AskRow part="rules" term="Rules">
                {rulesLine(needs(), r().has)}
              </AskRow>
            )}
          </Show>
          <Show when={r().leftOut.length}>
            <AskRow part="left-out" term="Left out">
              <For each={r().leftOut}>{(l) => <span class="exts-left-out">{l}</span>}</For>
            </AskRow>
          </Show>
        </dl>
      </div>
      <Show when={r().noServiceManager}>
        <p class="field-hint" data-item="extensions.approve#no-service-manager">
          {EXT_NO_MANAGER}
        </p>
      </Show>
      <p class="mcp-line">{EXT_TRUST}</p>
      <Show when={props.source.flowError()}>
        {(message) => (
          <p class="field-error" role="alert" data-item="extensions.approve#failed">
            {message()}
          </p>
        )}
      </Show>
      <div class="confirm-actions">
        <button type="button" class="button button-ghost" data-item="extensions.approve#cancel" onClick={() => props.source.closeAdd()}>
          Cancel
        </button>
        <button type="button" class="button button-primary" data-item={primaryMark()} disabled={busy()} onClick={() => void props.source.pressReviewPrimary()}>
          {primaryLabel()}
        </button>
      </div>
    </section>
  );
}

/** The page's first section: Add Extension, and the inline add flow when it is open. */
function AddView(props: { source: ExtensionsViewSource }) {
  const add = () => props.source.add();
  return (
    <div class="exts-add">
      <Show when={add().step === "closed"}>
        <div class="exts-add-head">
          <ButtonRow action={props.source.addStart} />
        </div>
      </Show>
      <Show when={add().step === "folder"}>
        <FolderStep source={props.source} />
      </Show>
      <Show when={add().step === "review"}>
        <ReviewStep source={props.source} />
      </Show>
    </div>
  );
}

/** The installed section's standing lines: review failure, through another computer, empty state, when-it-applies. */
function InstalledTop(props: { source: ExtensionsViewSource }) {
  const info = () => props.source.answer();
  return (
    <div class="exts-installed-top stack-2">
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
        <div class="empty" data-item="frame:extensions#empty">
          <p class="empty-title">{EXT_NONE}</p>
        </div>
      </Show>
      <Show when={info()?.rows.some((r) => r.hasCards)}>
        <p class="field-hint" data-item="extensions.installed#when-it-applies">
          {EXT_CARDS_NOTE}
        </p>
      </Show>
    </div>
  );
}

/** The peers' extensions: their names, the computer they came from, and Not Installed Here (EXT-011). */
function OtherComputers(props: { source: ExtensionsViewSource }) {
  const others = () => props.source.answer()?.others ?? [];
  return (
    <Show when={others().length}>
      <div data-item="extensions.installed#other-computers">
        <h3 class="sec-title">On Other Computers</h3>
        <ul class="exts-others">
          <For each={others()}>
            {(o) => (
              <li class="exts-other">
                <span class="exts-card-name">{o.title}</span>
                <Show when={o.from}>
                  <span class="field-hint">From {o.from}</span>
                </Show>
                <Chip>Not Installed Here</Chip>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  );
}

/** The installed cards (gate G3): one card per row over the two composites' part bindings. */
function InstalledEditor(props: { source: ExtensionsViewSource } & EditorProps<"extensions.installed" | "extensions.link-trust">) {
  const p = props;
  const field = p.fields["extensions.installed"];
  const info = () => p.source.answer();
  const rows = () => info()?.rows ?? [];
  const homeOf = () => info()?.home ?? home();
  const busy = () => rowReading(field) || rowReading(p.fields["extensions.link-trust"]);
  return (
    <div class="exts-installed" role="group" data-item="extensions.installed" aria-labelledby="exts-installed-name" aria-busy={busy() ? "true" : undefined}>
      <span class="visually-hidden" id="exts-installed-name">Turn on</span>
      <div class="exts-installed-inner" role="group" data-item="extensions.link-trust" aria-labelledby="exts-link-trust-name" aria-busy={busy() ? "true" : undefined}>
        <span class="visually-hidden" id="exts-link-trust-name">Let it link computers without asking</span>
        <Show when={info()}>
          <Show when={rows().length}>
            <p class="exts-count" role="status">
              {countLine(rows())}
            </p>
            <div class="exts-cards">
              <For each={rows()}>{(row) => <Card source={props.source} row={row} home={homeOf()} through={info()?.through} part={p.part} field={field} />}</For>
            </div>
          </Show>
        </Show>
      </div>
    </div>
  );
}

/** Extensions' own parts that save nothing, by the page's view names, over the source they draw. */
export function makeExtensionsViews(source: ExtensionsViewSource): Readonly<Record<string, () => JSX.Element>> {
  return {
    add: () => <AddView source={source} />,
    "installed-top": () => <InstalledTop source={source} />,
    "other-computers": () => <OtherComputers source={source} />,
  };
}

/** Extensions' bespoke editor, by the page's editor name, over the source it draws. */
export function makeExtensionsEditors(source: ExtensionsViewSource) {
  return {
    installed: (p: EditorProps<"extensions.installed" | "extensions.link-trust">) => <InstalledEditor source={source} {...p} />,
  };
}

/**
 * Settings → Extensions (§app.settings-dialog/extensions): this computer's extensions. Drawn by the Settings kit from
 * its page (src/lib/settings-pages/extensions.ts) over its one immediate form (settings-forms/extensions.ts), so its
 * two switches per card are parts of the composites, over field bindings. The live wiring (actions, the add flow's
 * inspection, removal, restart, log, list refresh and announcements) is one DOM-free factory
 * (src/lib/extensions-screen.ts createExtensionsLive); the component hands it Sova's functions and the tests and R1
 * states hand it stand-ins. The list polls while the tab is open; every change saves at once and reloads the list.
 */
export function ExtensionsSettingsSection(props: { onOpenServer?: () => void } = {}) {
  const live = createExtensionsLive({
    transport: pageTransport,
    cells: solidCells,
    fetchInstalled: getExtensionsInstalled,
    updates: getUpdates,
    every: (ms, fn) => {
      const timer = setInterval(fn, ms);
      return () => clearInterval(timer);
    },
    announce: (text) => {
      toast(text);
      announce(text);
    },
    openGeneralServer: () => props.onOpenServer?.(),
    listChanged: extensionListChanged,
  });
  onCleanup(() => live.dispose());
  const form = live.form;
  const source = live.source;

  onMount(() => {
    void ensureHome();
    void live.open();
  });

  // A standing read elsewhere reaches the switches while the form holds no edit.
  createEffect(() => {
    const d = source.answer();
    if (!d || form.saving()) return;
    const savedInstalled = form.field("extensions.installed").saved();
    const savedTrust = form.field("extensions.link-trust").saved();
    if (savedInstalled === undefined || savedTrust === undefined) return;
    if (!same(installedValueOf(d), savedInstalled) || !same(trustValueOf(d), savedTrust)) void form.load();
  });

  // A landed save refreshes the list (the answer, the states) and tells the app's extensions about the change.
  createEffect(() => {
    const a = form.field("extensions.installed").atOnce();
    const b = form.field("extensions.link-trust").atOnce();
    if (a?.state === "saved" || b?.state === "saved") live.refresh();
  });

  // Turning an extension on says so: on, and whether only new chats gain its cards (EXT-048).
  let lastSaved: { id: string; off: boolean }[] | undefined;
  createEffect(() => {
    const saved = form.field("extensions.installed").saved();
    if (saved === undefined) return;
    const now = installedEntries(saved);
    if (lastSaved) {
      const before = new Map(lastSaved.map((e) => [e.id, e.off]));
      for (const e of now) {
        if (before.get(e.id) === true && e.off === false) {
          const row = source.answer()?.rows.find((r) => r.key === e.id);
          live.announce(onToast(row?.title ?? e.id, row?.hasCards === true));
        }
      }
    }
    lastSaved = now;
  });

  // A program turned on here takes a moment to start: once a row's state changes, what it adds to the page comes at once.
  const states = createMemo(() => source.answer()?.rows.map((r) => `${r.key} ${r.state}`).join("\n"));
  createEffect(on(states, (_, before) => before !== undefined && extensionListChanged(), { defer: true }));

  return <PageView page={PAGE} forms={[form]} words={EXTENSIONS_WORDS} views={makeExtensionsViews(source)} editors={makeExtensionsEditors(source)} actions={EXTENSIONS_ACTIONS} />;
}
