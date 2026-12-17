import React, { useCallback, useMemo, useState } from "react";
import { View, Text, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useTranslation } from "react-i18next";
import type { HighlightToken } from "@getpaseo/highlight";
import {
  BlockCopyButton,
  blockCopyGlyphInset,
  blockCopyRoom,
} from "@/components/markdown/block-copy-button";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { useRevealsWithoutHover } from "@/hooks/hover-reveal";
import { SPACING } from "@/styles/theme";
import { syntaxTokenStyleFor } from "@/styles/syntax-token-styles";
import { CODE_SURFACE_DATASET } from "@/styles/code-surface";
import { highlightToKeyedLines, type KeyedLine } from "@/utils/highlight-cache";
import {
  markdownCopyCodeBlockDataSet,
  markdownCopyDataSet,
  TRAILING_CODE_LINE_BREAKS,
} from "@/assistant-selection-copy/markup";

interface HighlightedCodeBlockProps {
  code: string;
  language: string | null | undefined;
  inheritedStyles: TextStyle;
  textStyle: TextStyle;
}

// Fence info strings ("```ts", "```typescript", "```ts {1,3}") map to the
// extension-based parser table in @getpaseo/highlight. Aliases here only
// cover names that don't already match an extension key in parsers.ts.
const LANGUAGE_ALIASES: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
  python: "py",
  rust: "rs",
  golang: "go",
  "c++": "cpp",
  csharp: "cs",
  "c#": "cs",
  objc: "m",
  "objective-c": "m",
  markdown: "md",
  elixir: "ex",
  terraform: "tf",
  shell: "sh",
  ruby: "rb",
  kotlin: "kt",
  powershell: "ps1",
  pwsh: "ps1",
  protobuf: "proto",
  perl: "pl",
  latex: "tex",
  stex: "tex",
};

export function fenceLanguageToExtension(info: string | null | undefined): string | null {
  if (!info) return null;
  const first = info.trim().split(/\s+/)[0]?.toLowerCase();
  if (!first) return null;
  const normalized = first.replace(/^\./, "");
  return LANGUAGE_ALIASES[normalized] ?? normalized;
}

function stripTerminalFenceNewline(code: string): string {
  return code.endsWith("\n") ? code.slice(0, -1) : code;
}

export const HighlightedCodeBlock = React.memo(function HighlightedCodeBlock({
  code,
  language,
  inheritedStyles,
  textStyle,
}: HighlightedCodeBlockProps) {
  const compact = useIsCompactFormFactor();
  // Box styles (bg / padding / border / radius / margin) go on the wrapper View
  // so the absolute copy button positions relative to the visible code area,
  // not to a parent that includes the Text's own marginVertical.
  const { containerStyle, innerTextStyle, webContentStyle } = useMemo(
    () => splitFenceStyle(inheritedStyles, textStyle, compact),
    [inheritedStyles, textStyle, compact],
  );
  const renderedCode = useMemo(() => stripTerminalFenceNewline(code), [code]);
  const copyDataSet = useMemo(
    () => ({ ...CODE_SURFACE_DATASET, ...markdownCopyCodeBlockDataSet(language) }),
    [language],
  );

  const keyedLines = useMemo<KeyedLine[] | null>(
    () => highlightToKeyedLines(renderedCode, fenceLanguageToExtension(language)),
    [renderedCode, language],
  );

  const { t } = useTranslation();
  const revealsWithoutHover = useRevealsWithoutHover();
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setIsHovered(true), []);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);
  const controlsVisible = isHovered || revealsWithoutHover;
  // Copy the code without its trailing blank lines. A fence body ends in a newline,
  // and ends in more than one when the author left a blank line before the closing
  // fence; pasting any of them into a terminal runs the last line.
  const copyCode = useCallback(async () => {
    const content = code.replace(TRAILING_CODE_LINE_BREAKS, "");
    if (!content) return false;
    return Clipboard.setStringAsync(content);
  }, [code]);

  const codeContent = keyedLines ? renderCodeSegments(keyedLines) : renderedCode;

  return (
    <View
      style={containerStyle}
      dataSet={copyDataSet}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <Text style={innerTextStyle} dataSet={markdownCopyDataSet.code}>
        {isWeb ? <Text style={webContentStyle}>{codeContent}</Text> : codeContent}
      </Text>
      <BlockCopyButton
        onCopy={copyCode}
        visible={controlsVisible}
        label={t("message.actions.copyCode")}
      />
    </View>
  );
});

function renderCodeSegments(keyedLines: KeyedLine[]): React.ReactNode[] {
  const segments: React.ReactNode[] = [];
  for (let lineIndex = 0; lineIndex < keyedLines.length; lineIndex += 1) {
    const line = keyedLines[lineIndex];
    if (lineIndex > 0) {
      segments.push(<CodeTextSpan key={`${line.key}-newline`} text={"\n"} />);
    }
    for (const { key, token } of line.tokens) {
      segments.push(<TokenSpan key={`${line.key}-${key}`} token={token} />);
    }
  }
  return segments;
}

interface TokenSpanProps {
  token: HighlightToken;
}

const TokenSpan = React.memo(function TokenSpan({ token }: TokenSpanProps) {
  return (
    <Text style={token.style ? syntaxTokenStyleFor(token.style) : undefined}>{token.text}</Text>
  );
});

interface CodeTextSpanProps {
  text: string;
}

const CodeTextSpan = React.memo(function CodeTextSpan({ text }: CodeTextSpanProps) {
  return <Text>{text}</Text>;
});

interface SplitStyles {
  containerStyle: StyleProp<ViewStyle>;
  innerTextStyle: StyleProp<TextStyle>;
  webContentStyle?: StyleProp<TextStyle>;
}

const CONTAINER_BASE: ViewStyle = isWeb
  ? { position: "relative", minWidth: 0, maxWidth: "100%", overflow: "hidden" }
  : { position: "relative" };
const COPY_GLYPH_INSET = blockCopyGlyphInset({ spacing: SPACING });
const WEB_CODE_TEXT: TextStyle = isWeb
  ? ({
      userSelect: "text",
      overflowX: "auto",
      overflowY: "hidden",
      whiteSpace: "pre",
      overflowWrap: "normal",
    } as TextStyle)
  : {};
const WEB_CODE_CONTENT_BASE: TextStyle = isWeb
  ? ({
      display: "inline-block",
      minWidth: "100%",
      boxSizing: "border-box",
    } as unknown as TextStyle)
  : {};

function splitFenceStyle(
  inheritedStyles: TextStyle,
  textStyle: TextStyle,
  compact: boolean,
): SplitStyles {
  const {
    fontFamily,
    fontSize,
    color,
    padding,
    paddingTop,
    paddingBottom,
    paddingLeft,
    paddingRight,
    paddingHorizontal,
    paddingVertical,
    paddingStart,
    paddingEnd,
    ...restBox
  } = textStyle;
  const paddingBox: TextStyle = {};
  if (padding !== undefined) paddingBox.padding = padding;
  if (paddingTop !== undefined) paddingBox.paddingTop = paddingTop;
  if (paddingBottom !== undefined) paddingBox.paddingBottom = paddingBottom;
  if (paddingLeft !== undefined) paddingBox.paddingLeft = paddingLeft;
  if (paddingRight !== undefined) paddingBox.paddingRight = paddingRight;
  if (paddingHorizontal !== undefined) paddingBox.paddingHorizontal = paddingHorizontal;
  if (paddingVertical !== undefined) paddingBox.paddingVertical = paddingVertical;
  if (paddingStart !== undefined) paddingBox.paddingStart = paddingStart;
  if (paddingEnd !== undefined) paddingBox.paddingEnd = paddingEnd;

  // On web, place padding on an inline-block span inside the scrolling <Text> so
  // trailing right padding is preserved at max horizontal scroll while keeping
  // `pre > code` direct children intact for selection copy.
  const box: ViewStyle = isWeb
    ? (restBox as ViewStyle)
    : ({ ...restBox, ...paddingBox } as ViewStyle);
  const textOnly: TextStyle = {};
  if (fontFamily !== undefined) textOnly.fontFamily = fontFamily;
  if (fontSize !== undefined) textOnly.fontSize = fontSize;
  if (fontSize !== undefined) textOnly.lineHeight = Math.round(fontSize * 1.45);
  if (color !== undefined) textOnly.color = color;
  return {
    containerStyle: [box, CONTAINER_BASE, blockCopyRoom(compact, COPY_GLYPH_INSET)],
    innerTextStyle: isWeb
      ? [inheritedStyles, WEB_CODE_TEXT, textOnly]
      : [inheritedStyles, textOnly],
    webContentStyle: isWeb ? [WEB_CODE_CONTENT_BASE, paddingBox] : undefined,
  };
}
