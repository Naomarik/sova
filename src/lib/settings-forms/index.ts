/**
 * Every Settings screen's forms, one file per screen (shared/settings-kit/field.ts `Forms`): the save units its page
 * draws, each a `FormSpec` the page and the proof both run (rule R2). Complete: a screen fills in its own file and
 * never edits this one. DOM- and Solid-free: the proof imports it.
 */
import type { Forms } from "../../../shared/settings-kit";
import { FORMS as accounts } from "./accounts";
import { FORMS as alignment } from "./alignment";
import { FORMS as decisions } from "./decisions";
import { FORMS as experimental } from "./experimental";
import { FORMS as extensions } from "./extensions";
import { FORMS as general } from "./general";
import { FORMS as keyboard } from "./keyboard";
import { FORMS as mcpServers } from "./mcp-servers";
import { FORMS as memory } from "./memory";
import { FORMS as mergeQueue } from "./merge-queue";
import { FORMS as mesh } from "./mesh";
import { FORMS as models } from "./models";
import { FORMS as notifications } from "./notifications";
import { FORMS as organizations } from "./organizations";
import { FORMS as outreach } from "./outreach";
import { FORMS as overseer } from "./overseer";
import { FORMS as profiles } from "./profiles";
import { FORMS as publicLinks } from "./public-links";
import { FORMS as search } from "./search";
import { FORMS as summaries } from "./summaries";
import { FORMS as themes } from "./themes";
import { FORMS as voice } from "./voice";

/**
 * Settings a screen draws before its form exists: a G3 editor placed for its address before its screen is built.
 * Only shrinks: an entry whose setting has a form now fails (settings-pages.test.ts), so it can't be left stale.
 * A screen whose only drawn item is such an editor is not rebuilt yet (settings-kit-r1.test.ts).
 */
export const FORM_TO_COME: Readonly<Record<string, string>> = {
  "profiles.helpers": "Profiles' editor, placed for the spec address; its form comes with the Profiles screen (G3)",
};

export const FORMS: Forms = {
  general,
  models,
  accounts,
  "mcp-servers": mcpServers,
  search,
  extensions,
  alignment,
  profiles,
  overseer,
  notifications,
  decisions,
  summaries,
  memory,
  organizations,
  "merge-queue": mergeQueue,
  themes,
  keyboard,
  mesh,
  "public-links": publicLinks,
  outreach,
  voice,
  experimental,
};
