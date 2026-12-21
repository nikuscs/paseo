import type { MarkdownStyle } from "react-native-enriched-markdown";
import { proseLineHeight, type Theme } from "@/styles/theme";
import { isWeb } from "@/constants/platform";

// A chip reads as the words around it: no box, only its icon and colour.
const CHIP_PILL = { paddingHorizontal: 0, paddingVertical: 0, borderRadius: 0, borderWidth: 0 };
// Paths: no URL scheme but `file:` (a drive letter is not one), not a lone `/command`, not a
// forge `#12`, not a `#anchor`, and not a bare `www.` autolink.
// The library tries the longest pattern first, so these beat the catch-all above.
const FILE_LINK_PATTERN = String.raw`^(?!(?!file:)[a-zA-Z][a-zA-Z0-9+.-]+:)(?!/[A-Za-z][\w:.-]*$)(?!#)(?!www\.)(?!.*#\d+$).+`;
const COMMAND_LINK_PATTERN = String.raw`^/[A-Za-z][\w:.-]*$`;

// iOS Safari needs the prefix to override the gesture host's selection suppression.
const WEB_CONTAINER = { userSelect: "text", WebkitUserSelect: "text" } as const;

export function createMarkdownStyles(
  theme: Theme,
  {
    compact = false,
    muted = false,
    blockGap,
  }: { compact?: boolean; muted?: boolean; blockGap: number },
): { markdownStyle: MarkdownStyle; selectionColor: string; containerStyle?: typeof WEB_CONTAINER } {
  const fontSize = compact ? theme.fontSize.base : theme.fontSize.content;
  // Every block is followed by the same gap; the library drops it after the last block.
  const block = { marginTop: 0, marginBottom: blockGap };
  const paragraph = {
    fontSize,
    fontFamily: theme.fontFamily.ui,
    lineHeight: proseLineHeight(theme, fontSize),
    color: muted ? theme.colors.foregroundMuted : theme.colors.foregroundContent,
    ...block,
  };
  const heading = (scale: number) => ({
    ...paragraph,
    fontSize: Math.round(fontSize * scale),
    lineHeight: Math.round(fontSize * scale * 1.3),
    fontWeight: "bold",
  });
  return {
    containerStyle: isWeb ? WEB_CONTAINER : undefined,
    selectionColor: theme.colors.terminal.selectionBackground,
    markdownStyle: {
      paragraph,
      h1: heading(1.6),
      h2: heading(1.4),
      h3: heading(1.2),
      h4: heading(1.1),
      h5: heading(1),
      h6: { ...heading(1), color: theme.colors.foregroundMuted },
      list: {
        ...paragraph,
        bulletColor: theme.colors.foregroundMuted,
        markerColor: theme.colors.foregroundMuted,
        gapWidth: 7,
        itemSpacing: 4,
        marginLeft: 20,
      },
      blockquote: {
        ...paragraph,
        color: `${theme.colors.foreground}cc`,
        backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.surface2,
        borderWidth: 3,
        padding: 12,
        gapWidth: 8,
        admonitions: {
          note: { color: theme.colors.accentBright, backgroundColor: theme.colors.surface2 },
          tip: { color: theme.colors.statusSuccess, backgroundColor: theme.colors.surface2 },
          important: { color: theme.colors.statusMerged, backgroundColor: theme.colors.surface2 },
          warning: { color: theme.colors.statusWarning, backgroundColor: theme.colors.surface2 },
          caution: { color: theme.colors.statusDanger, backgroundColor: theme.colors.surface2 },
        },
      },
      link: { color: theme.colors.link, underline: false },
      linkVariants: {
        "^(?!https?://).+": {
          color: theme.colors.link,
        },
        // Reference chips on native: the library draws these as pills, and
        // `reference-chip/reference-pills.native.tsx` gives each its label and icon. Web
        // ignores `pill` and draws chips in its link renderer. Setting `fontFamily` keeps
        // inline-code file paths (e.g. `` `AGENTS.md` ``) in the UI font on native.
        [FILE_LINK_PATTERN]: {
          color: theme.colors.chip.file,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        [COMMAND_LINK_PATTERN]: {
          color: theme.colors.chip.command,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:agent/.*": {
          color: theme.colors.chip.agent,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:workspace/.*": {
          color: theme.colors.chip.workspace,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:project/.*": {
          color: theme.colors.chip.workspace,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:model/.*": {
          color: theme.colors.chip.model,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:profile/.*": {
          color: theme.colors.chip.profile,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:plugin/.*": {
          color: theme.colors.chip.plugin,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        "^paseo-tag:image/.*": {
          color: theme.colors.chip.file,
          fontFamily: theme.fontFamily.ui,
          pill: CHIP_PILL,
        },
        ...Object.fromEntries(
          Object.entries(theme.colors.chipBrand).map(([provider, color]) => [
            `^paseo-tag:model/${provider}(?:%2F.*)?$`,
            { color, fontFamily: theme.fontFamily.ui, pill: CHIP_PILL },
          ]),
        ),
      },
      code: {
        fontFamily: theme.fontFamily.mono === "ui-monospace" && !isWeb ? "" : theme.fontFamily.mono,
        fontScale: theme.fontSize.code / fontSize,
        color: theme.colors.foregroundCode,
        backgroundColor: theme.colors.surfaceCode,
        borderColor: "transparent",
      },
      codeBlock: {
        ...paragraph,
        fontFamily: theme.fontFamily.mono === "ui-monospace" && !isWeb ? "" : theme.fontFamily.mono,
        fontSize: theme.fontSize.code,
        color: theme.colors.foregroundCode,
        backgroundColor: theme.colors.surfaceCode,
        borderColor: theme.colors.border,
        borderRadius: 8,
        padding: 12,
        syntaxColors: { ...theme.colors.syntax },
      },
      table: {
        ...paragraph,
        borderColor: theme.colors.border,
        headerBackgroundColor: theme.colors.surface2,
        headerTextColor: theme.colors.foreground,
        rowEvenBackgroundColor: theme.colors.surface0,
        rowOddBackgroundColor: theme.colors.surface1,
      },
      taskList: {
        checkedTextColor: theme.colors.foregroundMuted,
        checkedColor: theme.colors.accent,
        checkmarkColor: theme.colors.accentForeground,
        borderColor: theme.colors.foregroundMuted,
      },
      inlineImage: { size: paragraph.lineHeight },
      image: { ...block, height: 320, resizeMode: "contain", borderRadius: 8 },
      thematicBreak: { ...block, color: theme.colors.border, height: 1 },
      math: {
        fontSize,
        color: paragraph.color,
        backgroundColor: "transparent",
        padding: 8,
        ...block,
        textAlign: "center",
      },
      inlineMath: {
        color: paragraph.color,
      },
    },
  };
}
