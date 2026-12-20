/**
 * For tests and the kit's generators only: hands the kit every screen's declarations (shared/settings/index), as each
 * screen's forms file hands over its own in the product. Import it for its effect.
 */
import { SETTINGS } from "../../../shared/settings/index";
import { knowDeclarations } from "./declarations";

knowDeclarations(SETTINGS as never);
