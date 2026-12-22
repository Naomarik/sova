/**
 * Settings kit (item 151 trim, item 138's drawer pattern): a page fact's row (read-only fact: its label, one value
 * slot saying what it says now, or that it is still reading, or why its read failed), moved out of the shared page
 * chunk into its own module. A screen whose page draws a `fact` row imports FACT_ROW_DRAWER from here and passes it as
 * PageView's `rowDrawers={{ fact: FACT_ROW_DRAWER }}`; PageView throws `PageView needs rowDrawers.fact for <id>`
 * without it. No behaviour changed.
 */
import { Match, Show, Switch, useContext, type JSX } from "solid-js";
import type { FactBinding, FactRowProps } from "../../../shared/settings-kit";
import { PageReading } from "./rows";

/**
 * A read-only fact: its label, then one value slot that says what it says now, or that it is still reading, or why
 * its read failed. A fact has a read of its own, which lands or fails on its own, so it keeps its own "Reading…";
 * but while the page's form read also runs and the fact has nothing yet, only the page's line speaks ("Not read
 * yet.") and the slot waits blank. The slot is the same one-line element in every state (blank: a no-break space),
 * so the row keeps its height when the value lands. The row is busy only while the fact's own read runs.
 */
export function FactRow(props: FactRowProps) {
  const fact: FactBinding = props.fact;
  const id = fact.decl.id;
  const page = useContext(PageReading);
  const waiting = () => fact.loading() && fact.text() === null && page !== null && page.reading();
  // The page's read failed: its banner says so, and the fact adds nothing (no line, no error of its own).
  const quiet = () => page?.failed?.() === true;
  return (
    <div class="field form-row row-fact" data-row={id} data-item={id} aria-busy={fact.loading() && !quiet() ? "true" : undefined}>
      <div class="form-row-text">
        <span class="field-label">{fact.decl.label}</span>
        <Show when={props.hint}>
          <span class="field-hint row-hint">{props.hint}</span>
        </Show>
      </div>
      <div class="form-row-control">
        <span class="fact-value">
          <Switch fallback={fact.text() ?? "\u00a0"}>
            <Match when={waiting() || quiet()}>{"\u00a0"}</Match>
            <Match when={fact.loading()}>
              <span class="field-hint row-loading">Reading…</span>
            </Match>
            <Match when={fact.error()}>
              {(err) => (
                <span class="field-error" role="alert">
                  {err()}
                </span>
              )}
            </Match>
          </Switch>
        </span>
      </div>
    </div>
  );
}


/** The fact row drawer PageView calls for a page `fact` item (item 151 trim). */
export const FACT_ROW_DRAWER = (props: FactRowProps): unknown => FactRow(props);
