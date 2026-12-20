// A DOM mount fixture for Summaries' Session titles section (desk 5 B1 / Kit 163): the real page section drawn by the
// kit's PageView with this screen's own page data, forms, words, views and row drawers. Test-side only.
import type { FormBinding, Page } from "../../shared/settings-kit";
import { PageView } from "../components/form/page";
import {
  SUMMARIES_ACTIONS,
  SUMMARIES_EDITORS,
  SUMMARIES_FACTS,
  SUMMARIES_OFFER,
  SUMMARIES_ROW_DRAWERS,
  SUMMARIES_VIEWS,
  SUMMARIES_WORDS,
} from "../components/SummariesSettings";
import { PAGE } from "./settings-pages/summaries";

const VALUES = (props: { form: FormBinding<any> }) => ({
  "summaries.titles-fallback": (): Readonly<Record<string, string>> => ({
    backend: (props.form.field("summaries.titles-primary") as unknown as { value(): { backend?: string } | undefined }).value()?.backend ?? "pi",
  }),
});

export function TitlesSection(props: { form: FormBinding<any> }) {
  const values = VALUES(props);
  const page = { ...PAGE, sections: PAGE.sections.filter((s) => s.id === "session-titles") } as unknown as Page<"summaries">;
  return (
    <PageView
      page={page}
      forms={[props.form]}
      words={SUMMARIES_WORDS}
      views={SUMMARIES_VIEWS}
      editors={SUMMARIES_EDITORS}
      facts={SUMMARIES_FACTS}
      actions={SUMMARIES_ACTIONS}
      rowDrawers={SUMMARIES_ROW_DRAWERS}
      values={values}
      offer={SUMMARIES_OFFER}
    />
  );
}
