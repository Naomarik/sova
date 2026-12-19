/**
 * Settings kit (item 87): a disclosure row over a fact part's binding (DisclosureBinding): a fact's part that opens a
 * document in the app's reading window (General's built-in Release Notes, general.version#built-in-notes). The button
 * carries the part's parity mark `<fact id>#<part>`, its plain-data label, and an optional plain-data title (item 95).
 * It is drawn only while the binding says it is offered, waits while its own read runs, and names the binding's
 * disabled reason as its description only (item 77 pattern: a visually hidden line, no visible text). Pressing reads
 * the document once, opens the reading window with it and the button as opener (focus returns on close), and a failed
 * read says today's toast: the part's failed words and the reason's sentence. It saves nothing.
 */
import { createSignal, Show } from "solid-js";
import type { DisclosureBinding, DisclosureRowProps } from "../../../shared/settings-kit";
import { openMarkdown } from "../../lib/markdown-viewer";
import { toast } from "../../lib/ui-state";

/** One sentence: a period added unless the text already ends a sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** A thrown read's reason as text. */
const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * Reads the disclosure's document and opens the reading window with it (opener passed so focus returns); a failed
 * read says today's toast words: "<failed> <reason sentence>", as today's Release Notes does.
 */
export async function runDisclosure(disclosure: DisclosureBinding, opener: HTMLElement | null = null): Promise<"opened" | "failed"> {
  try {
    const doc = await disclosure.read();
    openMarkdown({ title: doc.title, ...(doc.subtitle !== undefined ? { subtitle: doc.subtitle } : {}), markdown: doc.markdown, opener });
    return "opened";
  } catch (err) {
    toast(`${disclosure.failed} ${sentence(reasonOf(err))}`);
    return "failed";
  }
}

export function DisclosureRow(props: DisclosureRowProps) {
  const d = props.disclosure;
  const id = `${d.decl.id}#${d.part}`;
  const whyId = `disclosure-${id}-why`;
  const [loading, setLoading] = createSignal(false);
  const why = () => d.disabled();
  const press = async (e: MouseEvent & { currentTarget: HTMLButtonElement }) => {
    if (loading() || why() !== null) return;
    setLoading(true);
    try {
      await runDisclosure(d, e.currentTarget);
    } finally {
      setLoading(false);
    }
  };
  return (
    <Show when={d.offered()}>
      <div class="field row-disclosure" data-row={id} aria-busy={loading() ? "true" : undefined}>
        <div class="cluster">
          <button
            type="button"
            class="button button-sm"
            data-item={id}
            title={props.title}
            disabled={why() !== null}
            aria-disabled={loading() || why() !== null ? "true" : undefined}
            aria-busy={loading() ? "true" : undefined}
            aria-describedby={why() !== null ? whyId : undefined}
            onClick={(e) => void press(e)}
          >
            {d.label}
          </button>
        </div>
        <Show when={why()}>
          {(w) => (
            <span class="visually-hidden row-why" id={whyId}>
              {w()}
            </span>
          )}
        </Show>
      </div>
    </Show>
  );
}
