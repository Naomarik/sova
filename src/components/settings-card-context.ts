import { createContext } from "solid-js";
import type { SettingsCardScope } from "../lib/settings-card-live";

/**
 * Whether the view around a Settings change card may act on it (the overseer's own chat, or a Create chat). Its own
 * module, so a chat provides it without loading the card's code: the card itself (SettingsChangeCard.tsx) loads only
 * when a transcript draws one (SettingsToolCardLazy.tsx). Without a provider the card shows its state only.
 */
export const SettingsCardContext = createContext<SettingsCardScope>({ overseer: false, create: false });
