export interface SyncKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// Default fallback for non-web/non-native runtimes (e.g. unit tests).
export const mentionDecorationStorage: SyncKeyValueStorage | null = null;
