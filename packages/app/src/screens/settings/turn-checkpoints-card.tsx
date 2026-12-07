import { useCallback, useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { SettingsInfoTip, SettingsRow } from "@/components/settings";
import { Switch } from "@/components/ui/switch";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";

// Host-wide, persisted, and applied live by the daemon. Turning it off deletes saved snapshots.
export function TurnCheckpointsRow({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const isConnected = useHostRuntimeIsConnected(serverId);
  const isSupported = useHostFeature(serverId, "checkoutTurns");
  const { config, patchConfig } = useDaemonConfig(serverId);
  const mutation = useMutation({
    mutationFn: async (next: boolean) => {
      const result = await patchConfig({ turnCheckpoints: next });
      if (!result) {
        throw new Error(t("workspace.terminal.hostDisconnected"));
      }
      return result;
    },
  });

  const handleValueChange = useCallback(
    (next: boolean) => {
      mutation.mutate(next);
    },
    [mutation],
  );

  const infoTip = useMemo(
    () => (
      <SettingsInfoTip
        title={t("settings.host.agents.turnCheckpoints.title")}
        info={t("settings.host.agents.turnCheckpoints.info")}
      />
    ),
    [t],
  );

  if (!isConnected || !isSupported || !config) return null;

  return (
    <SettingsRow
      label={t("settings.host.agents.turnCheckpoints.title")}
      labelAccessory={infoTip}
      hint={t("settings.host.agents.turnCheckpoints.hint")}
      error={mutation.error?.message}
      errorTestID="host-page-turn-checkpoints-error"
      testID="host-page-turn-checkpoints-card"
    >
      <Switch
        value={config.turnCheckpoints !== false}
        onValueChange={handleValueChange}
        disabled={mutation.isPending}
        accessibilityLabel={t("settings.host.agents.turnCheckpoints.title")}
        testID="host-page-turn-checkpoints-switch"
      />
    </SettingsRow>
  );
}
