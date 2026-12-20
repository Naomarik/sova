import { SearchField } from "./form";

/**
 * Settings → Models' filter box: the kit's SearchField over the screen's own visit state (kept nowhere; cleared
 * when the tab is left or Settings closes). It is a view-only local control (main chat ruling; MOD-004): its input
 * carries data-local="Search models and providers" and the screen's test proves filtering saves nothing (no request,
 * no draft change, no dirty form). Kit item 148's import-graph scan reads this module too; the local-control registry
 * entry for an input (Kit item 150, { file, name, why }) is the named gap until Kit's tip has it.
 */
export function ModelsSearch(props: { source: { query(): string; setQuery(q: string): void }; disabled: boolean; describedBy?: string }) {
  return (
    <SearchField
      label="Search models and providers"
      placeholder="Search models"
      data-local="Search models and providers"
      spellcheck={false}
      disabled={props.disabled}
      describedBy={props.describedBy}
      value={props.source.query()}
      onInput={(v: string) => props.source.setQuery(v)}
    />
  );
}
