/**
 * The server's binding of every declared setting (shared/settings/index.ts) to its proof: a table over
 * every declaration id but the read-only facts, so a new declaration with no row fails the type check.
 * A row is a binding (settings-proof/bindings/<screen>.test.helper.ts) or `pending` with why; the
 * pending rows are counted by settings-proof/bindings.test.ts against a baseline that only shrinks.
 * Buttons (actions) are proven by their effect, refusal and confirmation, and wait here as pending until
 * their proof lands. Test code only: never shipped to the page.
 */
import type { Fact, SettingId, SETTINGS } from "../../shared/settings";
import type { Bound } from "./engine.test.helper";
import { ORGANIZATIONS_BINDINGS } from "./bindings/organizations.test.helper";

type Table = { [K in SettingId as (typeof SETTINGS)[K] extends Fact ? never : K]: Bound };

const pending = (why: string) => ({ pending: why });

export const SERVER_BINDINGS: Table = {
  ...ORGANIZATIONS_BINDINGS,
  "decisions.jev": pending("the Decisions chain's provider order: next"),
  "decisions.jev-key": pending("a secret file, not JSON: its proof saves through PUT /api/settings/decisions/key"),
  "decisions.remove-key": pending("a button: effect, refusal and confirmation"),
  "decisions.test": pending("a button: effect, refusal and confirmation"),
  "decisions.fallback": pending("the Decisions chain's provider order: next"),
  "decisions.attention": pending("the attention pass: next"),
  "decisions.reconcile": pending("reconcile's enabled(): next"),
  "decisions.message-labels": pending("the message labeller's pass: next"),
  "decisions.never-send-tui": pending("maySend through the attention pass: next"),
  "decisions.exclusions": pending("maySend through the attention pass: next"),
};
