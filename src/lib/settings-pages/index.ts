/**
 * Every Settings screen's page, one file per screen (shared/settings-kit/page.ts). Complete: a screen fills in its
 * own file and never edits this one. `Pages` holds it to the screen list, so a missing page fails the type check.
 * DOM- and Solid-free: the proof and the R1 check read it.
 */
import type { Pages } from "../../../shared/settings-kit";
import { PAGE as accounts } from "./accounts";
import { PAGE as alignment } from "./alignment";
import { PAGE as decisions } from "./decisions";
import { PAGE as experimental } from "./experimental";
import { PAGE as extensions } from "./extensions";
import { PAGE as general } from "./general";
import { PAGE as keyboard } from "./keyboard";
import { PAGE as mcpServers } from "./mcp-servers";
import { PAGE as memory } from "./memory";
import { PAGE as mergeQueue } from "./merge-queue";
import { PAGE as mesh } from "./mesh";
import { PAGE as models } from "./models";
import { PAGE as notifications } from "./notifications";
import { PAGE as organizations } from "./organizations";
import { PAGE as outreach } from "./outreach";
import { PAGE as overseer } from "./overseer";
import { PAGE as profiles } from "./profiles";
import { PAGE as publicLinks } from "./public-links";
import { PAGE as search } from "./search";
import { PAGE as summaries } from "./summaries";
import { PAGE as themes } from "./themes";
import { PAGE as voice } from "./voice";

export const PAGES: Pages = {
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
