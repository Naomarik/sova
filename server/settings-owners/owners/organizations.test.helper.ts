// The owners' readers for this screen's settings.
import { baton } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "organizations.messages-max": baton((s) => s.messagesMax),
  "organizations.photos": baton((s) => s.photos.enabled),
  "organizations.photos-per-message": baton((s) => s.photos.perMessage),
  "organizations.photo-mb": baton((s) => s.photos.maxBytes),
  "organizations.photos-per-conversation": baton((s) => s.photos.perConversation),
  "organizations.file-mb": baton((s) => s.files.maxBytes),
  "organizations.assistant-model": baton((s) => s.assistant, { samples: [{ model: "prov/m" }, { model: "prov/m", thinking: "high" }] }),
};
