import { createBadgeMemory } from "./editor-model";

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

// Badges by the text they send, shared by the composer and the sent messages in the chat.
export const badgeMemory = createBadgeMemory(browserStorage());
