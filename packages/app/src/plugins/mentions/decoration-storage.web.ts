import type { SyncKeyValueStorage } from "./decoration-storage";

function browserStorage(): SyncKeyValueStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const mentionDecorationStorage: SyncKeyValueStorage | null = browserStorage();
