import { useVoiceAudioEngineOptional } from "@/contexts/voice-context";
import { useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useHostFeature, useHostFeatureAvailability } from "@/runtime/host-features";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { createHostPluginCatalogCache } from "./client-bundles";
import { pluginExecutionApprovals } from "./execution-approval";
import { pluginListQueryKey } from "./plugin-list";
import { pluginRegistry } from "./registry";
import { syncPluginCatalog } from "./catalog-sync-model";

export function PluginCatalogSync({
  serverId,
  client,
}: {
  serverId: string;
  client: DaemonClient;
}) {
  const audio = useVoiceAudioEngineOptional();
  const connected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeatureAvailability(serverId, "plugins");
  const supportsProviderSnapshots = useHostFeature(serverId, "providersSnapshot");
  const pluginManagementSupported = useHostFeature(serverId, "pluginManagement");
  const queryClient = useQueryClient();
  const cache = useMemo(() => createHostPluginCatalogCache(serverId), [serverId]);

  useEffect(
    () =>
      syncPluginCatalog({
        serverId,
        client,
        audio,
        connected,
        supported,
        supportsProviderSnapshots,
        pluginManagementSupported,
        registry: pluginRegistry,
        approvals: pluginExecutionApprovals,
        cache,
        onCatalogChanged: () => {
          void queryClient.invalidateQueries({ queryKey: pluginListQueryKey(serverId) });
        },
      }),
    [
      audio,
      cache,
      client,
      connected,
      pluginManagementSupported,
      queryClient,
      serverId,
      supported,
      supportsProviderSnapshots,
    ],
  );

  useEffect(
    () => () => {
      pluginExecutionApprovals.clearHostPending(serverId);
      pluginRegistry.removeHost(serverId);
    },
    [serverId],
  );
  return null;
}
