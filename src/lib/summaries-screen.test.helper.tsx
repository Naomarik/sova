// Rule R1's screen module for Settings → Summaries: the live wiring the real page uses (re-exported from
// src/components/SummariesSettings.tsx, never a test-only copy) plus the named states and their fixtures from
// summaries-states.test.helper.tsx, so none of the test states ship in the app bundle.
export {
  SUMMARIES_WORDS,
  SUMMARIES_VIEWS,
  SUMMARIES_EDITORS,
  SUMMARIES_FACTS,
  SUMMARIES_FORM_OPTIONS,
  SUMMARIES_OFFER,
  SUMMARIES_ACTIONS,
  SUMMARIES_ROW_DRAWERS,
  SUMMARIES_VALUES,
} from "../components/SummariesSettings";
export { SUMMARIES_STATES } from "./summaries-states.test.helper";
