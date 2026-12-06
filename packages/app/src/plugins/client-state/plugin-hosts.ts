import { getHostRuntimeStore } from "@/runtime/host-runtime";
import type { PluginHostIdsSource } from "./source";

interface PluginHostsRuntime {
  getHosts(): readonly { serverId: string }[];
  subscribeHostList(listener: () => void): () => void;
  acquireDirectoryDemand(serverId: string): () => void;
}

/**
 * Every configured host, online or not, as Paseo's own sidebar lists them. Directory demand
 * restores a host's cached directory at once and refreshes it whenever the host is online, so a
 * plugin keeps an offline or reconnecting host's rows instead of losing them until it is back.
 */
export function createPluginHostIds(getRuntime: () => PluginHostsRuntime): PluginHostIdsSource {
  let snapshot: readonly string[] = [];
  const listeners = new Set<() => void>();
  let release: (() => void) | null = null;

  const source: PluginHostIdsSource = {
    getSnapshot() {
      const next = getRuntime()
        .getHosts()
        .map((host) => host.serverId);
      if (next.length !== snapshot.length || next.some((id, index) => id !== snapshot[index]))
        snapshot = Object.freeze(next);
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      if (!release) {
        const runtime = getRuntime();
        const demands = new Map<string, () => void>();
        const reconcile = () => {
          const ids = new Set(source.getSnapshot());
          for (const [id, releaseDemand] of demands) {
            if (!ids.has(id)) {
              demands.delete(id);
              releaseDemand();
            }
          }
          for (const id of ids) {
            if (!demands.has(id)) demands.set(id, runtime.acquireDirectoryDemand(id));
          }
        };
        const releaseHosts = runtime.subscribeHostList(() => {
          reconcile();
          for (const subscriber of listeners) subscriber();
        });
        reconcile();
        release = () => {
          releaseHosts();
          for (const releaseDemand of demands.values()) releaseDemand();
          demands.clear();
        };
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && release) {
          release();
          release = null;
        }
      };
    },
  };
  return source;
}
export const pluginHostIds = createPluginHostIds(getHostRuntimeStore);
