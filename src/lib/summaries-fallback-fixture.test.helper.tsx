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

export function TitlesSection(props: { form: FormBinding<any> }) {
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
      offer={SUMMARIES_OFFER}
    />
  );
}
