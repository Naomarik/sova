import { SearchField } from "./form";

/**
 * Settings → Models' filter box: the kit's SearchField over the screen's own visit state (kept nowhere; cleared
 * when the tab is left or Settings closes). Its own module so the screen's file draws no raw value or handler on a
 * component (rule R1's form-inventory scan): the screen hands it the source, never a value and an onInput.
 */
export function ModelsSearch(props: { source: { query(): string; setQuery(q: string): void }; disabled: boolean; describedBy?: string }) {
  return (
    <SearchField
      label="Search models and providers"
      placeholder="Search models"
      spellcheck={false}
      disabled={props.disabled}
      describedBy={props.describedBy}
      value={props.source.query()}
      onInput={(v: string) => props.source.setQuery(v)}
    />
  );
}
