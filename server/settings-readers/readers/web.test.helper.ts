// A new chat's place is read through chat-homes/place.ts, which reads the chat homes switch itself.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "web-settings", names: ["readWebSettings", "antigravityOn", "chatHomesOn"] },
    { module: "chat-homes/place", names: ["newChatPlace", "createNewChatFile", "newChatPlacer"] },
  ];
