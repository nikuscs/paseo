import type {
  PluginClientContext,
  PluginSidebarFooterButton,
  PluginSidebarFooterContentProps,
} from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";

// The footer belongs to no workspace: its content receives the host, theme, and layout only.
function HostDetails({ host, layout, theme, close }: PluginSidebarFooterContentProps) {
  const styles = useMemo(
    () => ({
      body: { gap: 12 },
      title: { color: theme.colors.foreground, fontSize: 18 },
      detail: { color: theme.colors.foregroundMuted },
      button: { padding: 8, borderRadius: 6, backgroundColor: theme.colors.surface2 },
      text: { color: theme.colors.foreground },
    }),
    [theme],
  );
  return (
    <View style={styles.body}>
      <Text style={styles.title}>{host.label}</Text>
      <Text style={styles.detail}>Host id: {host.id}</Text>
      <Text style={styles.detail}>
        {layout.compact ? "Compact" : "Wide"} layout on {layout.platform}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close host details"
        onPress={close}
        style={styles.button}
      >
        <Text style={styles.text}>Done</Text>
      </Pressable>
    </View>
  );
}

/**
 * An icon in the sidebar footer's bottom row. Users can hide it or move it in Settings > Sidebar;
 * on a narrow sidebar it moves behind the footer's overflow caret. Apps from before footer icons
 * have no `addSidebarFooterIcon`, so the example skips the icon there and keeps its other buttons.
 */
export function addFooterIconExample(client: PluginClientContext) {
  if (typeof client.addSidebarFooterIcon !== "function") return null;
  let presses = 0;

  function button(): PluginSidebarFooterButton {
    return {
      title: presses === 0 ? "Button examples" : `Button examples (${presses})`,
      icon: "MousePointerClick",
      behavior: {
        kind: "menu",
        items: [
          {
            kind: "item",
            id: "host",
            title: "Host details",
            icon: "Info",
            behavior: { kind: "popover", Content: HostDetails },
          },
          {
            kind: "item",
            id: "count",
            title: "Count a press",
            icon: "Plus",
            behavior: {
              kind: "action",
              onPress() {
                presses += 1;
                registration.update({ title: button().title });
              },
            },
          },
        ],
      },
    };
  }

  const registration = client.addSidebarFooterIcon({ id: "examples", button: button() });
  return registration;
}
