import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { withUnistyles } from "react-native-unistyles";
import type { TableRendererProps } from "react-native-enriched-markdown";
import { useTranslation } from "react-i18next";
import { createElementClipboardContent } from "@/assistant-selection-copy/content.web";
import { MARKDOWN_COPY_IGNORE_ATTRIBUTE } from "@/assistant-selection-copy/markup";
import { useRevealsWithoutHover } from "@/hooks/hover-reveal";
import { writeClipboardContent } from "@/utils/rich-clipboard";
import { getDefaultMarkdownClipboardEnvironment } from "@/utils/rich-clipboard-default-environment";
import { BlockCopyButton } from "./block-copy-button";

interface WebTableProps extends TableRendererProps {
  fadeColor: string;
}

const FADE_WIDTH = 28;
const SCROLL_EPSILON = 1;

const FADE_BASE: CSSProperties = {
  position: "absolute",
  top: 1,
  bottom: 1,
  width: FADE_WIDTH,
  pointerEvents: "none",
  transition: "opacity 120ms ease",
};

const COPY_IGNORE_PROPS = {
  [MARKDOWN_COPY_IGNORE_ATTRIBUTE]: "true",
};

/**
 * Web table host with horizontal scroll cues and a top-right copy control.
 * Margins stay on the non-scrolling outer box so the edge fades and copy
 * button remain pinned to the visible viewport while the table scrolls.
 */
export const WebTable = withUnistyles(
  function WebTable({ wrapperProps, tableProps, children, fadeColor }: WebTableProps) {
    const { t } = useTranslation();
    const scrollRef = useRef<HTMLDivElement>(null);
    const tableRef = useRef<HTMLTableElement>(null);
    const [hovered, setHovered] = useState(false);
    const [edges, setEdges] = useState({ left: false, right: false });
    const revealsWithoutHover = useRevealsWithoutHover();

    const enter = useCallback(() => setHovered(true), []);
    const leave = useCallback(() => setHovered(false), []);

    const updateScrollEdges = useCallback(() => {
      const el = scrollRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (maxScroll <= SCROLL_EPSILON) {
        setEdges((prev) => (!prev.left && !prev.right ? prev : { left: false, right: false }));
        return;
      }
      const isRtl = getComputedStyle(el).direction === "rtl";
      const offset = Math.abs(el.scrollLeft);
      const left = isRtl ? offset < maxScroll - SCROLL_EPSILON : offset > SCROLL_EPSILON;
      const right = isRtl ? offset > SCROLL_EPSILON : offset < maxScroll - SCROLL_EPSILON;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    }, []);

    useEffect(() => {
      updateScrollEdges();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(updateScrollEdges);
      if (scrollRef.current) observer.observe(scrollRef.current);
      if (tableRef.current) observer.observe(tableRef.current);
      return () => observer.disconnect();
    }, [updateScrollEdges]);

    const { outerStyle, scrollStyle, borderRadius } = useMemo(() => {
      const raw = wrapperProps.style ?? {};
      const { marginTop, marginBottom, marginLeft, marginRight, width, maxWidth, ...rest } = raw;
      return {
        outerStyle: {
          position: "relative" as const,
          minWidth: 0,
          maxWidth: maxWidth ?? "100%",
          width,
          marginTop,
          marginBottom,
          marginLeft,
          marginRight,
        },
        scrollStyle: {
          ...rest,
          minWidth: 0,
          maxWidth: "100%",
        },
        borderRadius: raw.borderRadius,
      };
    }, [wrapperProps.style]);

    const leftFadeStyle = useMemo<CSSProperties>(
      () => ({
        ...FADE_BASE,
        left: 1,
        background: `linear-gradient(to right, ${fadeColor}, transparent)`,
        borderTopLeftRadius: borderRadius,
        borderBottomLeftRadius: borderRadius,
        opacity: edges.left ? 1 : 0,
      }),
      [fadeColor, borderRadius, edges.left],
    );

    const rightFadeStyle = useMemo<CSSProperties>(
      () => ({
        ...FADE_BASE,
        right: 1,
        background: `linear-gradient(to left, ${fadeColor}, transparent)`,
        borderTopRightRadius: borderRadius,
        borderBottomRightRadius: borderRadius,
        opacity: edges.right ? 1 : 0,
      }),
      [fadeColor, borderRadius, edges.right],
    );

    const copy = useCallback(async () => {
      const content = scrollRef.current && createElementClipboardContent(scrollRef.current);
      if (!content) return false;
      return writeClipboardContent(content, getDefaultMarkdownClipboardEnvironment());
    }, []);

    return (
      <div style={outerStyle} onPointerEnter={enter} onPointerLeave={leave}>
        <div
          {...wrapperProps}
          ref={scrollRef}
          style={scrollStyle}
          onScroll={updateScrollEdges}
          data-markdown-table-scroll=""
        >
          <table {...tableProps} ref={tableRef}>
            {children}
          </table>
        </div>
        <div
          aria-hidden="true"
          data-markdown-table-fade="left"
          {...COPY_IGNORE_PROPS}
          style={leftFadeStyle}
        />
        <div
          aria-hidden="true"
          data-markdown-table-fade="right"
          {...COPY_IGNORE_PROPS}
          style={rightFadeStyle}
        />
        <BlockCopyButton
          onCopy={copy}
          visible={hovered || revealsWithoutHover}
          label={t("message.actions.copyTable")}
          backdrop
        />
      </div>
    );
  },
  (theme) => ({ fadeColor: theme.colors.surface0 }),
);
