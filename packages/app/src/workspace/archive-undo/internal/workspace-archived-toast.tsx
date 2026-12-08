import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { Shortcut } from "@/components/ui/shortcut";
import { useShortcutKeys } from "@/keyboard";

export function WorkspaceArchivedToast({
  count = 1,
  message: customMessage,
  onUndo,
  showUndoShortcut = true,
}: {
  count?: number;
  message?: string;
  onUndo: () => void;
  /** The badge names the workspace-archive undo shortcut; other undos leave it off. */
  showUndoShortcut?: boolean;
}) {
  const { t } = useTranslation();
  const undoKeys = useShortcutKeys("paseo/workspace.archive.undo");
  const undoShortcut = useMemo(
    () => (undoKeys ? <Shortcut chord={undoKeys} style={styles.shortcut} /> : null),
    [undoKeys],
  );
  const message =
    customMessage ??
    (count === 1
      ? t("sidebar.workspace.toasts.archived")
      : t("sidebar.workspace.toasts.archivedCount", { count }));

  return (
    <View style={styles.row}>
      <Text style={styles.message} numberOfLines={1}>
        {message}
      </Text>
      <Button
        size="sm"
        onPress={onUndo}
        testID="workspace-archived-toast-undo"
        trailing={showUndoShortcut ? undoShortcut : null}
        style={styles.undo}
      >
        {t("sidebar.workspace.toasts.undoArchive")}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // One line at every width: in a narrow sidebar the message gives way, never Undo.
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  undo: {
    flexShrink: 0,
  },
  // Cancels the badge's own inset, which would otherwise add to the button's gap.
  shortcut: {
    marginLeft: -theme.spacing[1],
  },
  message: {
    flexShrink: 1,
    minWidth: 0,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
  },
}));
