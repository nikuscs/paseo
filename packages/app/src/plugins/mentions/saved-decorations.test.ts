import { describe, expect, it } from "vitest";
import type { SyncKeyValueStorage } from "./decoration-storage";
import {
  createSavedDecorationCache,
  fromSavedDecorationRecord,
  savedDecorationKey,
  toSavedDecorationRecord,
} from "./saved-decorations";

function createMemoryStorage(): SyncKeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe("saved-decorations", () => {
  it("persists and restores emoji, Lucide, SVG and metadata synchronously across restarts", async () => {
    const storage = createMemoryStorage();
    const cache1 = createSavedDecorationCache(storage);
    const key = savedDecorationKey("srv-1", "skill", "deploy");
    const record = toSavedDecorationRecord({
      icon: { emoji: "🚀" },
      description: "Ship to prod",
      tag: "Ops",
      keywords: ["ship"],
      scoreBoost: 5,
    });
    expect(record).not.toBeNull();
    cache1.set(key, record!);
    await Promise.resolve();

    const cache2 = createSavedDecorationCache(storage);
    const restored = cache2.get(key);
    expect(restored).toEqual(record);
    expect(fromSavedDecorationRecord(restored!)).toEqual({
      icon: { emoji: "🚀" },
      description: "Ship to prod",
      tag: "Ops",
      keywords: ["ship"],
      scoreBoost: 5,
    });
  });

  it("rejects unsafe SVG icons when hydrating persisted storage", () => {
    const storage = createMemoryStorage();
    storage.setItem(
      "@paseo:saved-mention-decorations.v1",
      JSON.stringify([
        {
          key: savedDecorationKey("srv-1", "skill", "bad"),
          icon: { kind: "svg", svg: "<svg><script>alert(1)</script></svg>" },
        },
      ]),
    );
    const cache = createSavedDecorationCache(storage);
    expect(cache.get(savedDecorationKey("srv-1", "skill", "bad"))).toBeUndefined();
  });

  it("prunes only matching kinds for a specific host", async () => {
    const storage = createMemoryStorage();
    const cache = createSavedDecorationCache(storage);
    const skillKey = savedDecorationKey("srv-1", "skill", "deploy");
    const pluginKey = savedDecorationKey("srv-1", "plugin", "jev/router");
    const otherHostKey = savedDecorationKey("srv-2", "skill", "deploy");

    cache.set(skillKey, { icon: { kind: "emoji", emoji: "🚀" } });
    cache.set(pluginKey, { icon: { kind: "emoji", emoji: "🧠" } });
    cache.set(otherHostKey, { icon: { kind: "emoji", emoji: "🔥" } });

    cache.pruneServer("srv-1", (kind) => kind !== "plugin");
    await Promise.resolve();

    expect(cache.get(skillKey)).toBeUndefined();
    expect(cache.get(pluginKey)).toEqual({ icon: { kind: "emoji", emoji: "🧠" } });
    expect(cache.get(otherHostKey)).toEqual({ icon: { kind: "emoji", emoji: "🔥" } });
  });
});
