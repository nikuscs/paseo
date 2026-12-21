import { AppearanceText as Text } from "@/appearance/text";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View, type TextStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { isWeb } from "@/constants/platform";
import { formatCssFontFamilies } from "@/appearance/fonts";
import { CODE_SURFACE_DATASET } from "@/styles/code-surface";
import { syntaxTokenStyleFor } from "@/styles/syntax-token-styles";
import { DEFAULT_MONO_FONT_STACK, proseLineHeight } from "@/styles/theme";
import { inlineUnistylesStyle } from "@/styles/unistyles-inline-style";
import { buildPreviewRows, type PreviewRowType } from "./preview-rows";

// GitHub diff tints, matching git/diff-pane.tsx (addLineContainer /
// removeLineContainer). Hardcoded rgba is the documented diff exception to the
// "no raw hex outside the palette" rule (docs/design.md §13).
const REMOVED_TINT = "rgba(248, 81, 73, 0.1)";
const ADDED_TINT = "rgba(46, 160, 67, 0.15)";

interface PreviewOverrides {
  contentFontSize?: number;
  /** Prose line height as a multiple of the content size. */
  contentLineHeight?: number;
  monoFontFamily?: string;
  codeFontSize?: number;
}

interface AppearancePreviewProps {
  // Live draft values for the code font applied as inline overrides on top of the
  // themed styles (the while-typing path). Absent/empty fields fall back to the
  // theme value; an explicitly-empty family resolves to the default stack.
  overrides?: PreviewOverrides;
}

function resolveFamilyOverride(value: string | undefined, fallback: string): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return fallback;
  return isWeb ? (formatCssFontFamilies(trimmed) ?? fallback) : trimmed;
}

function resolveSizeOverride(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function buildCodeOverride(overrides: PreviewOverrides | undefined): TextStyle {
  if (!overrides) return {};
  const style: TextStyle = {};
  const fontFamily = resolveFamilyOverride(overrides.monoFontFamily, DEFAULT_MONO_FONT_STACK);
  if (fontFamily !== undefined) style.fontFamily = fontFamily;
  const fontSize = resolveSizeOverride(overrides.codeFontSize);
  if (fontSize !== undefined) {
    style.fontSize = fontSize;
    // Mirror applyAppearance's code line-height coupling so a larger draft size
    // doesn't clip while the user is still typing it.
    style.lineHeight = Math.round(fontSize * 1.5);
  }
  // High-churn draft values bypass the Unistyles CSS registry (docs/unistyles.md).
  return inlineUnistylesStyle(style);
}

// The line box needs both the size and the multiple, so a draft of either one sends both; the
// settings screen fills the other from the committed value.
function buildContentOverride(overrides: PreviewOverrides | undefined): TextStyle {
  const fontSize = resolveSizeOverride(overrides?.contentFontSize);
  const multiple = resolveSizeOverride(overrides?.contentLineHeight);
  if (fontSize === undefined || multiple === undefined) return {};
  return inlineUnistylesStyle({ fontSize, lineHeight: Math.round(fontSize * multiple) });
}

const PREVIEW_ROWS = buildPreviewRows();

// Marker color follows the diff stat tokens; a single style ref per type keeps it
// off the new-array-as-prop path. The marker is a child of the code <Text>, so it
// inherits the mono font + (draft) size and only overrides its color.
function markerStyle(type: PreviewRowType) {
  if (type === "add") return styles.markerAdd;
  if (type === "remove") return styles.markerRemove;
  return styles.markerContext;
}

// Self-contained live preview: a unified diff of a fixed TypeScript snippet in the
// code (mono) font with the selected syntax colors. All themed styling flows
// through StyleSheet.create((theme) => …) so it repaints when
// UnistylesRuntime.updateTheme commits a setting; the optional `overrides` layer
// inline styles for live-while-typing feedback on the code font.
export function AppearancePreview({ overrides }: AppearancePreviewProps) {
  const { t } = useTranslation();
  const contentOverride = useMemo(() => buildContentOverride(overrides), [overrides]);
  const codeOverride = useMemo(() => buildCodeOverride(overrides), [overrides]);
  const contentStyle = useMemo(() => [styles.contentSample, contentOverride], [contentOverride]);
  const codeStyle = useMemo(() => [styles.codeLine, codeOverride], [codeOverride]);
  const addRowStyle = useMemo(() => [styles.row, styles.addRow], []);
  const removeRowStyle = useMemo(() => [styles.row, styles.removeRow], []);

  function rowStyle(type: PreviewRowType) {
    if (type === "add") return addRowStyle;
    if (type === "remove") return removeRowStyle;
    return styles.row;
  }

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={t("settings.appearance.syntax.previewAccessibility")}
      dataSet={CODE_SURFACE_DATASET}
      style={styles.card}
    >
      <Text style={contentStyle}>{t("settings.appearance.syntax.previewContent")}</Text>
      {PREVIEW_ROWS.map((row) => (
        <View key={row.key} style={rowStyle(row.type)}>
          <Text style={codeStyle}>
            <Text style={markerStyle(row.type)}>{row.marker}</Text>
            {row.tokens.map((token) => (
              <Text
                key={token.key}
                style={token.style ? syntaxTokenStyleFor(token.style) : undefined}
              >
                {token.text}
              </Text>
            ))}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  card: {
    backgroundColor: theme.colors.surface1,
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    overflow: "hidden",
    paddingVertical: theme.spacing[2],
  },
  row: {
    paddingHorizontal: theme.spacing[3],
  },
  addRow: {
    backgroundColor: ADDED_TINT,
  },
  removeRow: {
    backgroundColor: REMOVED_TINT,
  },
  codeLine: {
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
    lineHeight: theme.lineHeight.diff,
    color: theme.colors.foreground,
    ...(isWeb ? { whiteSpace: "pre", overflowWrap: "normal" } : null),
  },
  contentSample: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.content,
    lineHeight: proseLineHeight(theme),
    paddingHorizontal: theme.spacing[3],
    paddingBottom: theme.spacing[2],
  },
  markerContext: {
    color: theme.colors.foregroundMuted,
  },
  markerAdd: {
    color: theme.colors.diffAddition,
  },
  markerRemove: {
    color: theme.colors.diffDeletion,
  },
}));
