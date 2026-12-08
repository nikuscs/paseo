import Storage from "expo-sqlite/kv-store";
import type { SyncKeyValueStorage } from "./decoration-storage";

// Synchronous on-device KV store so cold boots paint cached plugin icons on frame 0.
export const mentionDecorationStorage: SyncKeyValueStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
};
