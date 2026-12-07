import { useMemo } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { inlineUnistylesStyle } from "@/styles/unistyles-inline-style";

/**
 * Shown on touch surfaces while lines are being picked for one comment: the range grows
 * by tapping, so the comment starts from here instead of from a tap on a line.
 */
export function ReviewRangeSelectionBar({
  label,
  bottom,
  onCancel,
  onComment,
}: {
  /** The lines picked so far. */
  label: string;
  bottom: number;
  onCancel: () => void;
  onComment: () => void;
}) {
  const { t } = useTranslation();
  const anchorStyle = useMemo(() => [styles.anchor, inlineUnistylesStyle({ bottom })], [bottom]);
  return (
    <View pointerEvents="box-none" style={anchorStyle}>
      <View style={styles.bar} testID="review-range-selection-bar">
        <Text style={styles.label} testID="review-range-selection-label">
          {label}
        </Text>
        <Button
          variant="ghost"
          size="sm"
          accessibilityLabel={t("review.comment.cancelAccessibility")}
          testID="review-range-selection-cancel"
          onPress={onCancel}
        >
          {t("review.comment.cancel")}
        </Button>
        <Button
          variant="default"
          size="sm"
          accessibilityLabel={t("review.comment.add")}
          testID="review-range-selection-comment"
          onPress={onComment}
        >
          {t("review.comment.save")}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  anchor: {
    position: "absolute",
    left: theme.spacing[4],
    right: theme.spacing[4],
    alignItems: "center",
    zIndex: 10,
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingLeft: theme.spacing[4],
    paddingRight: theme.spacing[2],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.borderAccent,
    borderRadius: theme.borderRadius.lg,
    ...theme.shadow.md,
  },
  label: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    marginRight: theme.spacing[2],
  },
}));
