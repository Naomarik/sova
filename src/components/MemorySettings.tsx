import type { FormBinding } from "../../shared/settings-kit";
import { createSignal, For, onMount, Show } from "solid-js";
import type { MemoryType } from "../../shared/protocol";
import { initialHelpTab, MEMORY_HELP_SETTINGS, MEMORY_HELP_TABS, SIZE_LINES, uniichatTokens, type HelpDrawing } from "../lib/memory-help";
import { liveDelegateOptions } from "../lib/claude-catalog";
import { createMemoryLive, modelListFromResource, type MemoryViewSource } from "../lib/memory-screen";
import { sizeLabel } from "../lib/memory-ui";
import { memoryForm } from "../lib/memory-draft";
import { PAGE } from "../lib/settings-pages/memory";
import { copyText, home } from "../lib/ui-state";
import { parseVis } from "../vis/parse";
import { Figure } from "../vis/Figure";
import { viewFor } from "../vis/Visual";
import { PageView, type FormWords } from "./form/page";
import { MODEL_WORKER_ROW_DRAWER } from "./form/model-worker";
import { CHOICE_OUTSIDE_DRAWER } from "./form/choice-outside";
import { RESET_ITEM_DRAWER } from "./form/reset-button";
import { HelpPopover } from "./HelpPopover";
import { CopyButton } from "./ui";

/** The words Memory's form failures are said in. */
export const MEMORY_WORDS: FormWords = {
  readFailed: "Couldn't load the memory settings.",
  saveFailed: "Couldn't save the memory settings.",
  saveUnchanged: "Your saved choice is unchanged.",
};

/**
 * Memory's page row drawers, in this screen's own chunk: the slim worker model row for its two worker rows (Kit
 * items 138/158/168), the outside-choice row for its two size selects (Kit items 147/158) and the reset drawer (Kit 68/75b).
 */
export const MEMORY_ROW_DRAWERS = { modelWorker: MODEL_WORKER_ROW_DRAWER, select: CHOICE_OUTSIDE_DRAWER, reset: RESET_ITEM_DRAWER };

/** Memory's select-row templates (Kit item 24): the range and token figures MEM-015's outside size names. */
export const MEMORY_VALUES = {
  "memory.size-uniichat": (value: unknown) => ({ range: sizeLabel("uniichat", Number(value)), tokens: uniichatTokens(Number(value)) }),
  "memory.size-zoomable": (value: unknown) => ({ range: sizeLabel("zoomable", Number(value)) }),
  // Kit 169: the fallback's seed starts on the primary's backend (master MemorySettings.tsx:121, delegate-form.ts:212-213).
  "memory.fallback": () => {
    const primary = memoryForm.field("memory.summarizer").value();
    return { backend: primary?.backend ?? "claude-code" };
  },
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
 * Left/Right arrows (MEM-004). Static help text: it stays usable while the page reads or after a failed read, as
 * today (desk 6 S2; master MemorySettings.tsx:63,217).
 */
function MemoryHelp(props: { saved: MemoryType }) {
  const [tab, setTab] = createSignal<MemoryType>("uniichat");
  const tabs = new Map<MemoryType, HTMLButtonElement>();
  const step = (delta: number) => {
    const i = MEMORY_HELP_TABS.findIndex((t) => t.type === tab());
    const next = MEMORY_HELP_TABS[(i + delta + MEMORY_HELP_TABS.length) % MEMORY_HELP_TABS.length]!;
    setTab(next.type);
    tabs.get(next.type)?.focus();
  };
  const t0 = MEMORY_HELP_TABS[0]!;
  const t1 = MEMORY_HELP_TABS[1]!;
  return (
    <HelpPopover id="memory-help" label="How memory works" onOpen={() => setTab(initialHelpTab(props.saved))}>
      <div class="tabs" role="tablist" aria-label="Memory types" data-item="memory.how-it-works#keyboard">
        <button
          type="button"
          role="tab"
          class="tab"
          data-local="Memory help tab UniiChat"
          id={`memory-help-tab-${t0.type}`}
          aria-selected={tab() === t0.type}
          aria-controls={`memory-help-panel-${t0.type}`}
          tabindex={tab() === t0.type ? 0 : -1}
          ref={(el) => tabs.set(t0.type, el)}
          onClick={() => setTab(t0.type)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            step(e.key === "ArrowRight" ? 1 : -1);
          }}
        >
          {t0.label}
        </button>
        <button
          type="button"
          role="tab"
          class="tab"
          data-local="Memory help tab Zoomable compaction"
          id={`memory-help-tab-${t1.type}`}
          aria-selected={tab() === t1.type}
          aria-controls={`memory-help-panel-${t1.type}`}
          tabindex={tab() === t1.type ? 0 : -1}
          ref={(el) => tabs.set(t1.type, el)}
          onClick={() => setTab(t1.type)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            step(e.key === "ArrowRight" ? 1 : -1);
          }}
        >
          {t1.label}
        </button>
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
  return {
    "how-it-works": () => (
      <span class="memory-settings-title" data-item="memory.how-it-works#open">
        <span class="field-hint">Compare the UniiChat and Zoomable memory types.</span>
        <MemoryHelp saved={source.savedType()} />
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
          <Show when={form().loaded() && form().loadError() === null && !form().saving()}>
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
    home: () => home(),
    copyText: (text, done) => copyText(text, done),
    modelList: modelListFromResource(liveDelegateOptions()),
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
