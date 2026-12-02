import { SidebarAgentListSkeleton } from "@/components/sidebar-agent-list-skeleton";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { SidebarViewResolution } from "./catalog";

export function SidebarViewFrame({
  status,
  fallback,
  children,
  reload,
}: {
  status: SidebarViewResolution["status"];
  fallback: ReactNode;
  children: ReactNode;
  reload(): void;
}) {
  const { t } = useTranslation();
  if (status === "loading") return <SidebarAgentListSkeleton />;
  if (status === "error")
    return (
      <View style={styles.failure}>
        <Text style={styles.text}>{t("sidebar.view.readFailed")}</Text>
        <Button onPress={reload}>{t("common.actions.retry")}</Button>
      </View>
    );
  if (status === "plugin") return children;
  return fallback;
}
const styles = StyleSheet.create((theme) => ({
  failure: { padding: theme.spacing[4], gap: theme.spacing[3] },
  text: { color: theme.colors.foreground },
}));
