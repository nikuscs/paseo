import Storage from "expo-sqlite/kv-store";
import { createBadgeMemory } from "./editor-model";

// Badges by the text they send, kept across launches so a restored draft shows the same badges
// (icons included) and its commands as badges. Sent messages in the chat read the same memory.
export const badgeMemory = createBadgeMemory({
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
});
