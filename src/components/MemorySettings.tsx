import type { FormBinding } from "../../shared/settings-kit";
import { createSignal, For, onMount, Show } from "solid-js";
import type { MemoryType } from "../../shared/protocol";
import { initialHelpTab, MEMORY_HELP_SETTINGS, MEMORY_HELP_TABS, SIZE_LINES, uniichatTokens, type HelpDrawing } from "../lib/memory-help";
import { createMemoryLive, type MemoryViewSource } from "../lib/memory-screen";
import { sizeLabel } from "../lib/memory-ui";
import { memoryForm } from "../lib/memory-draft";
import { PAGE } from "../lib/settings-pages/memory";
import { copyText, home } from "../lib/ui-state";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { parseVis } from "../vis/parse";
import { Figure } from "../vis/Figure";
import { viewFor } from "../vis/Visual";
import { PageView, type FormWords } from "./form/page";
import { MODEL_ROW_DRAWER } from "./form/model-row";
import { readLineId } from "./form/rows";
import { HelpPopover } from "./HelpPopover";
import { CopyButton } from "./ui";

/** The words Memory's form failures are said in. */
export const MEMORY_WORDS: FormWords = {
  readFailed: "Couldn't load the memory settings.",
  saveFailed: "Couldn't save the memory settings.",
  saveUnchanged: "Your saved choice is unchanged.",
};

/** Memory's page row drawers (Kit item 138): ModelRow for its two model rows, in this screen's own chunk. */
export const MEMORY_ROW_DRAWERS = { model: MODEL_ROW_DRAWER };

/** Memory's select-row templates (Kit item 24): the range and token figures MEM-015's outside size names. */
export const MEMORY_VALUES = {
  "memory.size-uniichat": (value: unknown) => ({ range: sizeLabel("uniichat", Number(value)), tokens: uniichatTokens(Number(value)) }),
  "memory.size-zoomable": (value: unknown) => ({ range: sizeLabel("zoomable", Number(value)) }),
};

/**
 * The page's context as PageView passes it to a view (kit-shapes-round2 item 22): the forms the page draws (the
 * render check's fake forms or the screen's real one) and whether any of them reads. Undefined until the kit passes
 * it; the screen's live source then answers for its own form.
 */
type MemoryViewContext = { forms?: readonly FormBinding<any>[]; reading?: () => boolean };

/** One static drawing, drawn by the chat's renderer without its Source and Copy. */
function HelpFigure(props: { drawing: HelpDrawing }) {
  const parsed = parseVis(props.drawing.kind, props.drawing.body);
  // The sources are ours and memory-help.test.ts parses each one; a broken one draws nothing.
  return parsed.ok ? <Figure kind={props.drawing.kind} spec={parsed.spec} view={viewFor(props.drawing.kind)} /> : null;
}

/**
 * "How memory works" (§chat.memory/help): the `?` button and its card, its 2 tabs — opening on the saved default
 * type, else UniiChat — and what the settings change. Words and drawings are memory-help.ts's; the tabs keep
 * Left/Right arrows (MEM-004). Every control waits while the page reads or saves.
 */
function MemoryHelp(props: { saved: MemoryType; disabled: boolean; describedBy?: string }) {
  const [tab, setTab] = createSignal<MemoryType>("uniichat");
  const tabs = new Map<MemoryType, HTMLButtonElement>();
  const step = (delta: number) => {
    const i = MEMORY_HELP_TABS.findIndex((t) => t.type === tab());
    const next = MEMORY_HELP_TABS[(i + delta + MEMORY_HELP_TABS.length) % MEMORY_HELP_TABS.length]!;
    setTab(next.type);
    tabs.get(next.type)?.focus();
  };
  return (
    <HelpPopover id="memory-help" label="How memory works" disabled={props.disabled} describedBy={props.describedBy} onOpen={() => setTab(initialHelpTab(props.saved))}>
      <div class="tabs" role="tablist" aria-label="Memory types" data-item="memory.how-it-works#keyboard">
        <For each={MEMORY_HELP_TABS}>
          {(t) => (
            <button
              type="button"
              role="tab"
              class="tab"
              data-local="Memory help tab"
              id={`memory-help-tab-${t.type}`}
              aria-selected={tab() === t.type}
              aria-controls={`memory-help-panel-${t.type}`}
              tabindex={tab() === t.type ? 0 : -1}
              disabled={props.disabled}
              aria-describedby={props.describedBy}
              ref={(el) => tabs.set(t.type, el)}
              onClick={() => setTab(t.type)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                step(e.key === "ArrowRight" ? 1 : -1);
              }}
            >
              {t.label}
            </button>
          )}
        </For>
      </div>
      <For each={MEMORY_HELP_TABS}>
        {(t) => (
          <Show when={tab() === t.type}>
            <div class="memory-help-panel" role="tabpanel" id={`memory-help-panel-${t.type}`} aria-labelledby={`memory-help-tab-${t.type}`} data-item="memory.how-it-works">
              <div class="memory-help-text">
                <For each={t.sentences}>{(s) => <p>{s}</p>}</For>
              </div>
              <Show when={t.by && t.link}>
                <p class="memory-help-credit">
                  {t.label} is {t.by}.{" "}
                  <a href={t.link} target="_blank" rel="noopener noreferrer">
                    Read the design ↗
                  </a>
                </p>
              </Show>
              <For each={t.drawings}>{(d) => <HelpFigure drawing={d} />}</For>
            </div>
          </Show>
        )}
      </For>
      <section class="memory-help-settings" aria-labelledby="memory-help-settings-title">
        <h5 id="memory-help-settings-title">What the settings change</h5>
        <dl>
          <For each={MEMORY_HELP_SETTINGS}>
            {(s) => (
              <div>
                <dt>{s.term}</dt>
                <dd>{s.text}</dd>
              </div>
            )}
          </For>
        </dl>
      </section>
    </HelpPopover>
  );
}

/**
 * Memory's own parts that save nothing, by the page's view names (the help, the sizes' line and the stored-in path),
 * over the screen's live source: the file path and saved default type the one read named, the path copy, and the form
 * that says when its controls wait.
 */
export function makeMemoryViews(source: MemoryViewSource) {
  const formOf = (ctx?: MemoryViewContext): FormBinding<any> => ctx?.forms?.[0] ?? source.form;
  const readingOfView = (ctx?: MemoryViewContext): boolean => (ctx?.reading ? ctx.reading() : !source.form.loaded() && source.form.loadError() === null);
  /** Why the page's controls are off now ("Not read yet." / "Saving…"), or null. */
  const busyOf = (form: FormBinding<any>): boolean => form.field("memory.summarizer").disabled() !== null;
  return {
    "how-it-works": (ctx?: MemoryViewContext) => (
      <span class="memory-settings-title" data-item="memory.how-it-works#open">
        <MemoryHelp
          saved={source.savedType()}
          disabled={busyOf(formOf(ctx))}
          describedBy={readingOfView(ctx) ? readLineId("memory") : undefined}
        />
      </span>
    ),
    "sizes-applies": () => (
      <p class="field-hint" data-item="memory.size-uniichat#applies">
        {SIZE_LINES.both}
      </p>
    ),
    "stored-in": (ctx?: MemoryViewContext) => {
      const form = () => formOf(ctx);
      return (
        <div class="settings-delegate-file memory-stored-in" data-item="frame:memory#stored-in">
          <span>
            Stored in <code>{source.pathShown()}</code>.
          </span>
          <Show when={form().loaded() && !form().saving()}>
            <CopyButton label="Copy Path" text={() => source.pathShown()} onCopy={(t) => source.copyPath(t)} />
          </Show>
        </div>
      );
    },
  };
}

/**
 * Settings → Memory (§app.settings-dialog/memory): which model writes memory's summaries — a primary and an
 * optional fallback — and each type's Summary size, which every chat and the Overseer use. Drawn by the Settings kit
 * from its page (src/lib/settings-pages/memory.ts) over its one staged form (memory-draft.ts), so every control is a
 * kit row over a field binding. The live wiring (one open read of the form and the stored path/default type, the
 * views' source and Copy Path) is one DOM-free factory (src/lib/memory-screen.ts createMemoryLive): the component
 * hands it the page's transport, cells, home and toast; the tests hand it stand-ins. Read when the tab opens (the
 * panel is mounted only while its tab is): a clean form starts from what's saved, a form holding edits keeps them and
 * rebases on the read.
 */
export function MemorySettings() {
  const live = createMemoryLive({
    form: memoryForm,
    transport: pageTransport,
    cells: solidCells,
    home: () => home(),
    copyText: (text, done) => copyText(text, done),
  });
  onMount(() => void live.open());
  const views = makeMemoryViews(live.source);
  return (
    <PageView
      page={PAGE}
      forms={[memoryForm]}
      words={MEMORY_WORDS}
      views={views}
      rowDrawers={MEMORY_ROW_DRAWERS}
      values={MEMORY_VALUES}
      offer={live.offer}
    />
  );
}
