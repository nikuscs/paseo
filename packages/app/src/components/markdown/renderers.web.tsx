import { Text, View } from "react-native";
import {
  forwardRef,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ComponentProps,
  type MouseEvent,
} from "react";
import {
  registerKaTeXStyleLoader,
  type CodeBlockRendererProps,
  type LinkRendererProps,
  type MarkdownRenderers,
} from "react-native-enriched-markdown";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { buildInternalLinkRoute } from "@getpaseo/protocol/internal-link";
import { classifyLink } from "@getpaseo/protocol/link-classification";
import { isExternalHref, parseFileProtocolUrl } from "@/assistant-file-links/parse";
import { useFileLink } from "@/assistant-file-links";
import {
  MARKDOWN_COPY_LINK_TITLE_ATTRIBUTE,
  MARKDOWN_COPY_RECOGNIZED_LINK_ATTRIBUTE,
  MARKDOWN_COPY_SOURCE_CODE_ATTRIBUTE,
  MARKDOWN_COPY_SOURCE_TEXT_ATTRIBUTE,
} from "@/assistant-selection-copy/markup";
import { getIsElectron } from "@/constants/platform";
import { useForgeShorthand } from "@/git/forge-shorthand";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { HighlightedCodeBlock } from "@/components/highlighted-code-block";
import type { Theme } from "@/styles/theme";
import { useStableEvent } from "@/hooks/use-stable-event";
import { describeLinkReference } from "@/reference-chip";
import { InlineReferenceChip } from "@/reference-chip/inline-chip.web";
import { useMarkdownReferences } from "@/reference-chip/markdown-context";
import { useOpenLinkMenu } from "./link-menu";
import { MermaidFence } from "./fence/mermaid";
import { isRecognizedLink, markdownLinkSource } from "./source";
import { PENDING_MARKDOWN_LINK } from "./streaming";
import { MarkdownStreamingContext } from "./streaming-context";
import { WebBlockquote } from "./quote-block.web";
import { WebTable } from "./table-block.web";

const ThemedCodeBlock = withUnistyles(HighlightedCodeBlock);
const codeStyle = (theme: Theme) => ({
  inheritedStyles: {
    color: theme.colors.foregroundCode,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
  },
  textStyle: { backgroundColor: theme.colors.surfaceCode, padding: 12, borderRadius: 8 },
});
function WebCodeBlock({ code, language }: CodeBlockRendererProps) {
  if (language?.toLowerCase() === "mermaid") return <MermaidFence code={code} />;
  return <ThemedCodeBlock code={code} language={language} uniProps={codeStyle} />;
}

// The library styles links inline, so a stylesheet :hover rule cannot underline them.
const LINK_HOVER_STYLE = { textDecoration: "underline" } as const;

function PendingWebLink({
  anchorProps,
  children,
}: Pick<LinkRendererProps, "anchorProps" | "children">) {
  const style = useMemo(
    () => ({ ...anchorProps.style, overflowWrap: "anywhere" as const }),
    [anchorProps.style],
  );
  return <span style={style}>{children}</span>;
}

function WebLink(props: LinkRendererProps) {
  const streaming = useContext(MarkdownStreamingContext);
  if (streaming && props.link.url === PENDING_MARKDOWN_LINK) {
    return <PendingWebLink anchorProps={props.anchorProps}>{props.children}</PendingWebLink>;
  }
  return <InteractiveWebLink {...props} />;
}

function resolveWebAnchorHref(rawHref: string | undefined): string | undefined {
  if (!rawHref) return undefined;
  if (parseFileProtocolUrl(rawHref) || /^[A-Za-z]:[\\/]/.test(rawHref)) {
    return rawHref;
  }
  const classified = classifyLink(rawHref);
  if (classified.kind === "block") {
    // Blocked schemes and unroutable paseo:// links become inert spans.
    // Non-URL strings (reason === "invalid") stay intact for relative/workspace file paths.
    return classified.reason === "invalid" ? rawHref : undefined;
  }
  if (classified.kind === "internal") {
    // On plain browser Web, rewrite navigable paseo:// links to their in-app route so
    // middle-click opens a new Paseo Web tab instead of launching Desktop. On Electron,
    // keep paseo:// so setWindowOpenHandler routes it through the desktop opener.
    return getIsElectron() ? rawHref : buildInternalLinkRoute(classified.target);
  }
  return rawHref;
}

function matchesLinkDestination(
  text: string | null,
  rawDestination: string | undefined,
  destination: string,
  isWebUrl: boolean,
): boolean {
  const trimmed = text?.trim();
  if (!trimmed) return false;
  if (trimmed === rawDestination || trimmed === destination) return true;
  if (!isWebUrl) return false;
  const classified = classifyLink(trimmed);
  return classified.kind === "web" && classified.url === destination;
}

interface WebLinkTooltipState {
  skipTooltip: boolean;
  title: string | null;
  destination: string | null;
}

function resolveWebLinkTooltip(input: {
  forgeUrl: string | null | undefined;
  tooltipPath: string | null;
  rawDestination: string | undefined;
  rawTitle: string | undefined;
  visibleText: string | null;
}): WebLinkTooltipState {
  const { forgeUrl, tooltipPath, rawDestination, rawTitle, visibleText } = input;
  const knownDestination = forgeUrl ?? tooltipPath ?? null;
  // File tokens like `README.md:10` or `C:\Users\Me\App.ts` parse as valid schemes in `new URL`;
  // require `isExternalHref` so unresolved file links do not show a lowercased pseudo-URL.
  const classified =
    !knownDestination && rawDestination && isExternalHref(rawDestination)
      ? classifyLink(rawDestination)
      : null;
  const destination =
    knownDestination ?? (classified && classified.kind !== "block" ? classified.url : null);
  const title = rawTitle?.trim() || null;
  const isWebUrl = classified?.kind === "web";

  if (
    !knownDestination &&
    !title &&
    destination !== null &&
    matchesLinkDestination(visibleText, rawDestination, destination, isWebUrl)
  ) {
    return { skipTooltip: true, title: null, destination: null };
  }

  const showDestination =
    destination !== null && !matchesLinkDestination(title, rawDestination, destination, isWebUrl);

  return {
    skipTooltip: false,
    title,
    destination: showDestination ? destination : null,
  };
}

function WebLinkTooltipBody({
  title,
  destination,
}: {
  title: string | null;
  destination: string | null;
}) {
  if (title && destination) {
    return (
      <View style={styles.tooltipBody}>
        <Text selectable={false} style={styles.tooltipTitle}>
          {title}
        </Text>
        <Text selectable={false} style={styles.tooltipDestination}>
          {destination}
        </Text>
      </View>
    );
  }
  return (
    <Text selectable={false} style={styles.tooltipPath}>
      {title ?? destination}
    </Text>
  );
}

function InteractiveWebLink({ link, anchorProps, text, plainText, children }: LinkRendererProps) {
  const forgeShorthand = useForgeShorthand();
  // A forge reference like `#12` carries its web URL so hover, copy and new-tab opens work.
  const forgeUrl = link.sourceType === "text" ? forgeShorthand?.resolve(link.url) : null;
  const { tooltipPath, onHoverIn } = useFileLink(
    forgeUrl ? markdownLinkSource(forgeUrl) : markdownLinkSource(link.url, link.sourceType),
  );
  const references = useMarkdownReferences();
  const linkText = text ?? link.url;
  const reference = useMemo(
    () =>
      references && !forgeUrl
        ? describeLinkReference({
            url: link.url,
            sourceType: link.sourceType,
            text: linkText,
            ...references,
          })
        : null,
    [references, forgeUrl, link.url, link.sourceType, linkText],
  );
  const rawDestination = forgeUrl ?? anchorProps.href;
  const resolvedHref = resolveWebAnchorHref(rawDestination);
  const visibleText = plainText ?? null;
  const tooltipState = useMemo(
    () =>
      resolveWebLinkTooltip(
        // A reference chip names its target itself: its tooltip shows the link's title and the
        // resolved file path, never a pseudo-URL such as an agent or workspace tag's.
        reference
          ? {
              forgeUrl: null,
              tooltipPath,
              rawDestination: tooltipPath ? rawDestination : undefined,
              rawTitle: anchorProps.title,
              visibleText: null,
            }
          : {
              forgeUrl,
              tooltipPath,
              rawDestination,
              rawTitle: anchorProps.title,
              visibleText,
            },
      ),
    [anchorProps.title, forgeUrl, rawDestination, reference, tooltipPath, visibleText],
  );
  const hasTooltipContent =
    !tooltipState.skipTooltip && (tooltipState.title !== null || tooltipState.destination !== null);
  const [hovered, setHovered] = useState(false);
  const handleMouseEnter = useCallback(() => setHovered(true), []);
  const handleMouseLeave = useCallback(() => setHovered(false), []);
  const anchorStyle = useMemo(
    () => ({
      ...anchorProps.style,
      overflowWrap: "anywhere" as const,
      ...(hovered && resolvedHref !== undefined ? LINK_HOVER_STYLE : null),
    }),
    [anchorProps.style, hovered, resolvedHref],
  );
  // Selection copy pastes a link Paseo recognized as the text the reply showed.
  const recognized = isRecognizedLink(link);
  const copyAnchorProps = useMemo(() => {
    const base =
      hasTooltipContent && anchorProps.title !== undefined
        ? {
            ...anchorProps,
            title: undefined,
            [MARKDOWN_COPY_LINK_TITLE_ATTRIBUTE]: anchorProps.title,
          }
        : anchorProps;
    if (!recognized) return base;
    const marked = { ...base, [MARKDOWN_COPY_RECOGNIZED_LINK_ATTRIBUTE]: "true" };
    // A chip may show the words shorter; a selection still copies them as the reply wrote them.
    if (!reference) return marked;
    return {
      ...marked,
      [MARKDOWN_COPY_SOURCE_TEXT_ATTRIBUTE]: linkText,
      ...(link.sourceType === "inline-code" ? { [MARKDOWN_COPY_SOURCE_CODE_ATTRIBUTE]: "" } : {}),
    };
  }, [anchorProps, hasTooltipContent, recognized, reference, linkText, link.sourceType]);
  const openLinkMenu = useOpenLinkMenu();
  const handleContextMenu = useStableEvent((event: MouseEvent) => {
    const point = { x: event.pageX, y: event.pageY };
    if (!openLinkMenu?.({ url: link.url, sourceType: link.sourceType }, point)) return;
    event.preventDefault();
    event.stopPropagation();
  });
  const content = reference ? <InlineReferenceChip badge={reference} /> : children;
  if (resolvedHref === undefined) {
    return <span style={anchorStyle}>{content}</span>;
  }
  const anchor = (
    <a
      {...copyAnchorProps}
      href={resolvedHref}
      style={anchorStyle}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onContextMenu={handleContextMenu}
    >
      {content}
    </a>
  );
  if (tooltipState.skipTooltip) {
    return anchor;
  }
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild onHoverIn={onHoverIn} onFocus={onHoverIn}>
        <InlineLinkTrigger>{anchor}</InlineLinkTrigger>
      </TooltipTrigger>
      {hasTooltipContent ? (
        <TooltipContent side="top" align="start" maxWidth={520}>
          <WebLinkTooltipBody title={tooltipState.title} destination={tooltipState.destination} />
        </TooltipContent>
      ) : null}
    </Tooltip>
  );
}
// TooltipTrigger also supplies native Pressable handlers; forward only DOM events.
// A View renders a div, which is invalid inside the library's prose paragraphs.
const InlineLinkTrigger = forwardRef<HTMLSpanElement, ComponentProps<"span">>(
  function InlineLinkTrigger(
    { children, onPointerEnter, onPointerLeave, onMouseEnter, onMouseLeave, onFocus, onBlur },
    ref,
  ) {
    return (
      <span
        ref={ref}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
      </span>
    );
  },
);
const styles = StyleSheet.create((theme) => ({
  tooltipBody: {
    gap: theme.spacing[0.5],
  },
  tooltipPath: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
  },
  tooltipTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  tooltipDestination: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
  },
}));

registerKaTeXStyleLoader(async () => {
  const mod = await import("./katex-styles.web");
  mod.ensureKaTeXStyles();
});

export const WEB_RENDERERS: MarkdownRenderers = {
  codeBlock: WebCodeBlock,
  link: WebLink,
  blockquote: WebBlockquote,
  table: WebTable,
};
