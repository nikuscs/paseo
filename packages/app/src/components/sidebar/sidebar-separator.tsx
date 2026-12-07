import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { hiddenSeparatorStyles, useSeparatorLines } from "@/components/separator-lines";

/**
 * Edge-to-edge separator line for sidebars. Must render outside any horizontally
 * padded container so the line runs the full sidebar width — matching the
 * separator beneath the workspace sidebar's "New agent" header.
 */
export function SidebarSeparator({ testID }: { testID?: string } = {}) {
  const separatorLines = useSeparatorLines();
  return (
    <View style={[styles.line, !separatorLines && hiddenSeparatorStyles.bottom]} testID={testID} />
  );
}

const styles = StyleSheet.create((theme) => ({
  line: {
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
}));
