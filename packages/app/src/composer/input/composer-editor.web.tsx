import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { Extension, Node as TiptapNode, type Editor } from "@tiptap/core";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text as TiptapText } from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { TextSelection } from "@tiptap/pm/state";
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
} from "@tiptap/react";
import File from "lucide-react-native/icons/file";
import Folder from "lucide-react-native/icons/folder";
import Sparkles from "lucide-react-native/icons/sparkles";
import SquareSlash from "lucide-react-native/icons/square-slash";
import { withUnistyles } from "react-native-unistyles";
import { AgentProfileGlyph } from "@/agent-profiles";
import { ForegroundProviderIcon, MentionProjectIcon } from "@/composer/mention-ui";
import { extractLinkedClipboardMarkdown } from "@/composer/pasted-text.web";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import type { LayoutValue } from "@/components/ui/control-sizing";
import { isCompactBreakpoint } from "@/constants/layout";
import { COMPOSER_PADDING_HORIZONTAL, COMPOSER_PADDING_TOP } from "./toolbar-rails";
import {
  createBadgeMemory,
  buildBadgeNodeJson,
  buildDocJsonFromPlainText,
  buildInlineNodesFromLine,
  COMPOSER_BADGE_NODE_NAME,
  computeMinimalTextDiff,
  getDocBadgeRanges,
  pmPosToTextOffset,
  serializeDocText,
  textOffsetToPmPos,
  type ComposerEditorHandle,
  type ComposerEditorKeyDownEvent,
  type ComposerEditorProps,
} from "./composer-editor-model";
import {
  formatBadgeTooltip,
  type ComposerBadgeKind,
  type ComposerBadgeSpec,
  type ComposerTextRange,
} from "@/composer/mentions";

const STYLE_ID = "paseo-tiptap-composer-styles";
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const badgeMemory = createBadgeMemory(browserStorage());
const rememberedBadges = badgeMemory.badges;

function ensureComposerEditorStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
/*
 * The host bleeds into the composer's top and side padding and the gap above the toolbar:
 * negative margins cancel the matching padding, so layout is unchanged while lines scroll
 * under the padding instead of being cut at its edge, and the whole band takes clicks.
 */
.paseo-composer-editor-host {
  width: auto;
  flex-shrink: 1;
  box-sizing: border-box;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  margin: calc(-1 * var(--paseo-composer-bleed-top)) calc(-1 * var(--paseo-composer-bleed-x))
    calc(-1 * var(--paseo-composer-bleed-bottom));
  padding: var(--paseo-composer-bleed-top) var(--paseo-composer-bleed-x)
    var(--paseo-composer-bleed-bottom);
  cursor: text;
  /* Lines scrolling through the bled padding fade out instead of meeting the toolbar or the
     frame edge. The mask is fixed to the box, so it only ever covers the padding bands. */
  --paseo-composer-fade: linear-gradient(
    to bottom,
    transparent 0,
    #000 var(--paseo-composer-bleed-top),
    #000 calc(100% - var(--paseo-composer-bleed-bottom)),
    transparent 100%
  );
  -webkit-mask-image: var(--paseo-composer-fade);
  mask-image: var(--paseo-composer-fade);
}

/* The editor fills the host, so a click below a short draft lands in it. */
.paseo-composer-editor-host > div {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
}

.paseo-composer-editor-host .ProseMirror {
  width: 100%;
  flex: 1 0 auto;
  box-sizing: border-box;
  outline: none;
  border: 0;
  margin: 0;
  padding: 0;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: break-word;
  color: var(--paseo-composer-color);
  font-size: var(--paseo-composer-font-size);
  line-height: var(--paseo-composer-line-height);
  font-family: var(--paseo-composer-font-family);
  font-weight: var(--paseo-composer-font-weight);
  caret-color: var(--paseo-composer-color);
}

.paseo-composer-editor-host .ProseMirror p {
  margin: 0;
  padding: 0;
}

.paseo-composer-editor-host .ProseMirror p.is-editor-empty:first-child {
  position: relative;
}

/* Absolute, not the usual float + height 0: overflow: hidden (for the
   ellipsis) would clip a zero-height box to nothing. */
.paseo-composer-editor-host .ProseMirror p.is-editor-empty:first-child::before {
  content: attr(data-placeholder);
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  pointer-events: none;
  color: var(--paseo-composer-placeholder);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/*
 * Pin badges to the line top instead of the text baseline: an inline-flex baseline comes from
 * its first child, so a project icon (a lettered square) and an SVG icon sat at different
 * heights. The badge is 2px shorter than the line, so a 1px offset centers it.
 */
.paseo-composer-badge-wrapper {
  display: inline-flex;
  vertical-align: top;
  margin-top: 1px;
  margin-inline: 1px;
}

.paseo-composer-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--paseo-composer-badge-gap);
  max-width: 100%;
  height: calc(var(--paseo-composer-line-height) - 2px);
  padding-inline: var(--paseo-composer-badge-px);
  border-radius: var(--paseo-composer-badge-radius);
  border: var(--paseo-composer-badge-border-width) solid var(--paseo-composer-badge-border);
  background: var(--paseo-composer-badge-bg);
  color: var(--paseo-composer-badge-text);
  font-size: var(--paseo-composer-badge-font-size);
  font-weight: var(--paseo-composer-font-weight);
  line-height: 1;
  user-select: none;
  white-space: nowrap;
  box-sizing: border-box;
}

/* Commands and skills carry a soft accent tint; the label keeps full text contrast. */
.paseo-composer-badge[data-badge-kind="skill"],
.paseo-composer-badge[data-badge-kind="command"] {
  background: color-mix(in srgb, var(--paseo-composer-accent) 16%, var(--paseo-composer-badge-bg));
  border-color: color-mix(in srgb, var(--paseo-composer-accent) 40%, var(--paseo-composer-badge-border));
}

.paseo-composer-badge-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 0;
}

.paseo-composer-badge-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 24ch;
}

.ProseMirror-selectednode .paseo-composer-badge {
  border-color: var(--paseo-composer-ring);
  box-shadow: 0 0 0 1px var(--paseo-composer-ring);
}
`;
  document.head.append(style);
}

interface ComposerEditorThemeTokens {
  color: string;
  placeholderColor: string;
  fontSize: number;
  lineHeight: number;
  fontWeight: string;
  uiFontFamily: string;
  monoFontFamily: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  accent: string;
  ring: string;
  badgeFontSize: number;
  badgeRadius: number;
  badgeGap: number;
  badgePaddingX: number;
  badgeBorderWidth: number;
  badgeIconSize: number;
  /** The composer padding the host bleeds into; see the host rule. */
  bleedTop: number;
  bleedX: number;
  bleedBottom: number;
}

const ThemedBadgeSparkles = withUnistyles(Sparkles, (theme: Theme) => ({
  color: theme.colors.accentBright,
  size: theme.iconSize.xs,
}));

const ThemedBadgeCommand = withUnistyles(SquareSlash, (theme: Theme) => ({
  color: theme.colors.accentBright,
  size: theme.iconSize.xs,
}));

const ThemedBadgeFile = withUnistyles(File, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
  size: theme.iconSize.xs,
}));

const ThemedBadgeFolder = withUnistyles(Folder, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
  size: theme.iconSize.xs,
}));

const ThemedProfileBadgeIcon = withUnistyles(AgentProfileGlyph, (theme: Theme) => ({
  size: theme.iconSize.xs,
}));

function ComposerBadgeIcon({
  kind,
  provider,
  serverId,
  profileIcon,
  profileColor,
  projectRootPath,
  label,
}: {
  kind: ComposerBadgeKind;
  provider?: string | null;
  serverId?: string | null;
  profileIcon?: string | null;
  profileColor?: string | null;
  projectRootPath?: string | null;
  label: string;
}) {
  if ((kind === "project" || kind === "workspace") && projectRootPath && serverId) {
    return (
      <MentionProjectIcon
        serverId={serverId}
        rootPath={projectRootPath}
        name={label}
        size={ICON_SIZE.xs}
      />
    );
  }
  if ((kind === "model" || kind === "agent") && provider) {
    return (
      <ForegroundProviderIcon
        provider={provider}
        serverId={serverId ?? undefined}
        size={ICON_SIZE.xs}
      />
    );
  }
  if (kind === "profile") {
    return (
      <ThemedProfileBadgeIcon
        icon={profileIcon ?? undefined}
        color={profileColor ?? undefined}
        provider={provider ?? undefined}
        serverId={serverId ?? undefined}
      />
    );
  }
  if (kind === "skill") {
    return <ThemedBadgeSparkles />;
  }
  if (kind === "command") {
    return <ThemedBadgeCommand />;
  }
  if (kind === "directory") {
    return <ThemedBadgeFolder />;
  }
  return <ThemedBadgeFile />;
}

function ComposerBadgeView({ node }: NodeViewProps) {
  const kind = (node.attrs.kind as ComposerBadgeKind | undefined) ?? "skill";
  const label = typeof node.attrs.label === "string" ? node.attrs.label : "";
  const text = typeof node.attrs.text === "string" ? node.attrs.text : label;
  const provider = typeof node.attrs.provider === "string" ? node.attrs.provider : null;
  const serverId = typeof node.attrs.serverId === "string" ? node.attrs.serverId : null;
  const profileIcon = typeof node.attrs.profileIcon === "string" ? node.attrs.profileIcon : null;
  const profileColor = typeof node.attrs.profileColor === "string" ? node.attrs.profileColor : null;
  const projectRootPath =
    typeof node.attrs.projectRootPath === "string" ? node.attrs.projectRootPath : null;

  return (
    <NodeViewWrapper as="span" className="paseo-composer-badge-wrapper">
      <span
        className="paseo-composer-badge"
        data-badge-kind={kind}
        data-testid={`composer-badge-${kind}`}
        title={formatBadgeTooltip(text)}
      >
        <span className="paseo-composer-badge-icon">
          <ComposerBadgeIcon
            kind={kind}
            provider={provider}
            serverId={serverId}
            profileIcon={profileIcon}
            profileColor={profileColor}
            projectRootPath={projectRootPath}
            label={label}
          />
        </span>
        <span className="paseo-composer-badge-label">{label}</span>
      </span>
    </NodeViewWrapper>
  );
}

const ComposerBadgeNode = TiptapNode.create({
  name: COMPOSER_BADGE_NODE_NAME,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      kind: { default: "skill" },
      label: { default: "" },
      text: { default: "" },
      provider: { default: null },
      serverId: { default: null },
      profileIcon: { default: null },
      profileColor: { default: null },
      projectRootPath: { default: null },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-composer-badge]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, "data-composer-badge": "" }];
  },
  renderText({ node }) {
    return typeof node.attrs.text === "string" ? node.attrs.text : "";
  },
  addNodeView() {
    return ReactNodeViewRenderer(ComposerBadgeView, { as: "span" });
  },
});

const ComposerKitExtension = Extension.create({
  name: "paseoComposerKit",
  addKeyboardShortcuts() {
    return {
      "Shift-Enter": ({ editor }) => editor.commands.splitBlock(),
    };
  },
});

interface TiptapEditorInnerProps extends ComposerEditorProps {
  themeTokens: ComposerEditorThemeTokens;
}

const TiptapEditorInner = forwardRef<ComposerEditorHandle, TiptapEditorInnerProps>(
  function TiptapEditorInner(allProps, ref) {
    const {
      initialValue = "",
      onChangeText,
      onFocus,
      onBlur,
      onKeyDown,
      onSelectionChange,
      onRenderedLinesChange,
      placeholder = "",
      accessibilityLabel,
      editable = true,
      scrollEnabled = true,
      autoFocus = false,
      isMonospace = false,
      minHeight,
      maxHeight,
      paddingRight,
      fullscreen = false,
      themeTokens,
      testID,
    } = allProps;

    ensureComposerEditorStyles();

    const textRef = useRef(initialValue);
    const selectionRef = useRef({ start: initialValue.length, end: initialValue.length });
    const isComposingRef = useRef(false);
    const suppressUpdateEmitRef = useRef(false);
    const editorRef = useRef<Editor | null>(null);
    const placeholderRef = useRef(placeholder);
    placeholderRef.current = placeholder;

    const callbacksRef = useRef({
      onChangeText,
      onFocus,
      onBlur,
      onKeyDown,
      onSelectionChange,
      onRenderedLinesChange,
    });
    callbacksRef.current = {
      onChangeText,
      onFocus,
      onBlur,
      onKeyDown,
      onSelectionChange,
      onRenderedLinesChange,
    };

    const emitSelection = (current: Editor) => {
      const start = pmPosToTextOffset(current.state.doc, current.state.selection.from);
      const end = pmPosToTextOffset(current.state.doc, current.state.selection.to);
      if (selectionRef.current.start === start && selectionRef.current.end === end) return;
      selectionRef.current = { start, end };
      callbacksRef.current.onSelectionChange?.({ start, end });
    };

    const emitText = (current: Editor) => {
      const nextText = serializeDocText(current.state.doc);
      if (nextText === textRef.current) return;
      textRef.current = nextText;
      callbacksRef.current.onChangeText?.(nextText);
    };

    const editor = useEditor({
      immediatelyRender: true,
      editable,
      autofocus: autoFocus ? "end" : false,
      content: buildDocJsonFromPlainText(initialValue, rememberedBadges),
      extensions: [
        Document,
        Paragraph,
        TiptapText,
        UndoRedo,
        Placeholder.configure({
          showOnlyWhenEditable: false,
          placeholder: () => placeholderRef.current,
        }),
        ComposerBadgeNode,
        ComposerKitExtension,
      ],
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": accessibilityLabel ?? "",
          "data-composer-input": "",
          ...(testID ? { "data-testid": testID } : {}),
        },
        handleDOMEvents: {
          compositionstart: () => {
            isComposingRef.current = true;
            return false;
          },
          compositionend: () => {
            isComposingRef.current = false;
            const current = editorRef.current;
            if (current) {
              emitText(current);
              emitSelection(current);
            }
            return false;
          },
        },
        handleKeyDown: (_view, domEvent) => {
          let defaultPrevented = false;
          const event: ComposerEditorKeyDownEvent = {
            key: domEvent.key,
            shiftKey: domEvent.shiftKey,
            metaKey: domEvent.metaKey,
            ctrlKey: domEvent.ctrlKey,
            altKey: domEvent.altKey,
            isComposing: domEvent.isComposing || isComposingRef.current,
            keyCode: domEvent.keyCode,
            preventDefault: () => {
              defaultPrevented = true;
              domEvent.preventDefault();
            },
          };
          callbacksRef.current.onKeyDown?.(event);
          return defaultPrevented;
        },
        handlePaste: (view, event) => {
          const markdownText = extractLinkedClipboardMarkdown(event.clipboardData);
          if (markdownText === null) return false;
          event.preventDefault();
          const current = editorRef.current;
          if (current) {
            const doc = buildDocJsonFromPlainText(markdownText, rememberedBadges);
            if (doc.content.length === 1) {
              view.dispatch(view.state.tr.insertText(markdownText));
            } else {
              current.commands.insertContent(doc.content);
            }
          }
          return true;
        },
      },
      onUpdate: ({ editor: current }) => {
        if (suppressUpdateEmitRef.current || isComposingRef.current) return;
        emitText(current);
        emitSelection(current);
      },
      onSelectionUpdate: ({ editor: current }) => {
        if (suppressUpdateEmitRef.current || isComposingRef.current) return;
        emitSelection(current);
      },
      onFocus: () => {
        callbacksRef.current.onFocus?.();
      },
      onBlur: () => {
        callbacksRef.current.onBlur?.();
      },
    });

    editorRef.current = editor;

    useEffect(() => {
      if (!editor || editor.isDestroyed) return;
      editor.setEditable(editable, false);
    }, [editor, editable]);

    useEffect(() => {
      if (!editor || editor.isDestroyed) return;
      editor.view.dispatch(editor.state.tr);
    }, [editor, placeholder]);

    useLayoutEffect(() => {
      if (!editor || editor.isDestroyed) return;
      const dom = editor.view.dom;
      if (accessibilityLabel !== undefined) {
        dom.setAttribute("aria-label", accessibilityLabel);
      }
      if (testID) {
        dom.setAttribute("data-testid", testID);
      }
    }, [editor, accessibilityLabel, testID]);

    // Single sizing owner on web: CSS handles min/max height & scroll, ResizeObserver only reports line count.
    useEffect(() => {
      if (!editor || editor.isDestroyed || typeof ResizeObserver === "undefined") return;
      const dom = editor.view.dom;
      const reportLines = () => {
        const lineHeight = themeTokens.lineHeight;
        if (lineHeight <= 0) return;
        const lines = Math.max(1, Math.round(dom.scrollHeight / lineHeight));
        callbacksRef.current.onRenderedLinesChange?.(lines);
      };
      const observer = new ResizeObserver(reportLines);
      observer.observe(dom);
      reportLines();
      return () => observer.disconnect();
    }, [editor, themeTokens.lineHeight]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return;
          current.view.focus();
        },
        blur: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return;
          current.view.dom.blur();
        },
        isFocused: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return false;
          return (
            current.isFocused ||
            (typeof document !== "undefined" && document.activeElement === current.view.dom)
          );
        },
        getText: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return textRef.current;
          const next = serializeDocText(current.state.doc);
          textRef.current = next;
          return next;
        },
        getSelection: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return selectionRef.current;
          const start = pmPosToTextOffset(current.state.doc, current.state.selection.from);
          const end = pmPosToTextOffset(current.state.doc, current.state.selection.to);
          selectionRef.current = { start, end };
          return selectionRef.current;
        },
        replaceText: (nextText, selection) => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) {
            textRef.current = nextText;
            if (selection) selectionRef.current = selection;
            return;
          }
          const currentText = serializeDocText(current.state.doc);
          const diff = computeMinimalTextDiff(currentText, nextText);
          textRef.current = nextText;
          suppressUpdateEmitRef.current = true;
          try {
            if (diff) {
              const badgeRanges = getDocBadgeRanges(current.state.doc);
              const touchesExistingBadge = badgeRanges.some(
                (badge) => diff.start < badge.end && diff.previousEnd > badge.start,
              );
              const isSingleLineInsertion = !diff.insertedText.includes("\n");
              if (!touchesExistingBadge && isSingleLineInsertion && badgeRanges.length > 0) {
                // Surgical range replacement preserves every untouched live badge node.
                const pmFrom = textOffsetToPmPos(current.state.doc, diff.start, "start");
                const pmTo = textOffsetToPmPos(current.state.doc, diff.previousEnd, "end");
                const inlineNodes = buildInlineNodesFromLine(diff.insertedText, rememberedBadges);
                if (inlineNodes.length === 0) {
                  current.commands.deleteRange({ from: pmFrom, to: pmTo });
                } else {
                  current.commands.insertContentAt({ from: pmFrom, to: pmTo }, inlineNodes, {
                    updateSelection: false,
                  });
                }
              } else {
                current.commands.setContent(buildDocJsonFromPlainText(nextText, rememberedBadges), {
                  emitUpdate: false,
                });
              }
            }
            const target = selection ?? { start: nextText.length, end: nextText.length };
            const from = textOffsetToPmPos(current.state.doc, target.start, "start");
            const to = textOffsetToPmPos(current.state.doc, target.end, "end");
            const tr = current.state.tr.setSelection(
              TextSelection.create(current.state.doc, from, to),
            );
            current.view.dispatch(tr);
            selectionRef.current = target;
          } finally {
            suppressUpdateEmitRef.current = false;
          }
        },
        setSelection: (selection) => {
          selectionRef.current = selection;
          const current = editorRef.current;
          if (!current || current.isDestroyed) return;
          const from = textOffsetToPmPos(current.state.doc, selection.start, "start");
          const to = textOffsetToPmPos(current.state.doc, selection.end, "end");
          const tr = current.state.tr.setSelection(
            TextSelection.create(current.state.doc, from, to),
          );
          current.view.dispatch(tr);
        },
        reset: () => {
          textRef.current = "";
          selectionRef.current = { start: 0, end: 0 };
          const current = editorRef.current;
          if (!current || current.isDestroyed) return;
          suppressUpdateEmitRef.current = true;
          try {
            current.commands.clearContent(false);
          } finally {
            suppressUpdateEmitRef.current = false;
          }
        },
        getNativeRef: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return null;
          return current.view.dom;
        },
        insertBadge: (range: ComposerTextRange, badge: ComposerBadgeSpec, appendSpace = true) => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return;
          badgeMemory.remember(badge);
          const pmFrom = textOffsetToPmPos(current.state.doc, range.start, "start");
          const pmTo = textOffsetToPmPos(current.state.doc, range.end, "end");
          const content = [buildBadgeNodeJson(badge)];
          if (appendSpace) {
            content.push({ type: "text", text: " " });
          }
          current
            .chain()
            .focus()
            .insertContentAt({ from: pmFrom, to: pmTo }, content, { updateSelection: true })
            .run();
        },
        getBadgeRanges: () => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) return [];
          return getDocBadgeRanges(current.state.doc);
        },
      }),
      [],
    );

    const bleedY = themeTokens.bleedTop + themeTokens.bleedBottom;

    // A press in the bled padding, or below a short draft, is outside the ProseMirror root:
    // place the caret at the nearest text position instead of losing the click.
    const handleHostMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
      const current = editorRef.current;
      if (!current || current.isDestroyed || !current.isEditable || event.button !== 0) return;
      const dom = current.view.dom;
      if (event.target instanceof Node && dom.contains(event.target)) return;
      event.preventDefault();
      const rect = dom.getBoundingClientRect();
      const coords = {
        left: Math.min(Math.max(event.clientX, rect.left + 1), rect.right - 1),
        top: Math.min(Math.max(event.clientY, rect.top + 1), rect.bottom - 1),
      };
      const position = current.view.posAtCoords(coords)?.pos;
      const chain = current.chain();
      if (position === undefined) {
        chain.focus("end").run();
      } else {
        chain.setTextSelection(position).focus(undefined, { scrollIntoView: false }).run();
      }
    }, []);

    const cssVars = useMemo(
      () =>
        ({
          "--paseo-composer-color": themeTokens.color,
          "--paseo-composer-placeholder": themeTokens.placeholderColor,
          "--paseo-composer-font-size": `${themeTokens.fontSize}px`,
          "--paseo-composer-line-height": `${themeTokens.lineHeight}px`,
          "--paseo-composer-font-weight": themeTokens.fontWeight,
          "--paseo-composer-font-family": isMonospace
            ? themeTokens.monoFontFamily
            : themeTokens.uiFontFamily,
          "--paseo-composer-badge-bg": themeTokens.badgeBg,
          "--paseo-composer-badge-border": themeTokens.badgeBorder,
          "--paseo-composer-badge-text": themeTokens.badgeText,
          "--paseo-composer-accent": themeTokens.accent,
          "--paseo-composer-ring": themeTokens.ring,
          "--paseo-composer-badge-font-size": `${themeTokens.badgeFontSize}px`,
          "--paseo-composer-badge-radius": `${themeTokens.badgeRadius}px`,
          "--paseo-composer-badge-gap": `${themeTokens.badgeGap}px`,
          "--paseo-composer-badge-px": `${themeTokens.badgePaddingX}px`,
          "--paseo-composer-badge-border-width": `${themeTokens.badgeBorderWidth}px`,
          "--paseo-composer-bleed-top": `${themeTokens.bleedTop}px`,
          "--paseo-composer-bleed-x": `${themeTokens.bleedX}px`,
          "--paseo-composer-bleed-bottom": `${themeTokens.bleedBottom}px`,
          // Border-box sizing: the bled padding is added so the text area keeps its height.
          minHeight: fullscreen || minHeight === undefined ? undefined : minHeight + bleedY,
          maxHeight: fullscreen || maxHeight === undefined ? undefined : maxHeight + bleedY,
          // Inline, so it beats the fixed height MessageInput's style prop maps onto this host:
          // that height comes from the textarea measurer, which never measures this editor.
          height: fullscreen ? `calc(100% + ${bleedY}px)` : "auto",
          flex: fullscreen ? 1 : undefined,
          paddingRight: `${themeTokens.bleedX + (paddingRight ?? 0)}px`,
          overflowY: scrollEnabled || fullscreen ? "auto" : "hidden",
        }) as React.CSSProperties,
      [
        bleedY,
        fullscreen,
        isMonospace,
        maxHeight,
        minHeight,
        paddingRight,
        scrollEnabled,
        themeTokens,
      ],
    );

    return (
      <div className="paseo-composer-editor-host" style={cssVars} onMouseDown={handleHostMouseDown}>
        <EditorContent editor={editor} />
      </div>
    );
  },
);

const ThemedTiptapEditor = withUnistyles(TiptapEditorInner, (theme: Theme, rt) => ({
  themeTokens: {
    color: theme.colors.foreground,
    placeholderColor: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.content,
    lineHeight: Math.round(theme.fontSize.content * 1.4),
    fontWeight: theme.fontWeight.normal,
    uiFontFamily: theme.fontFamily.ui,
    monoFontFamily: theme.fontFamily.mono,
    badgeBg: theme.colors.surface2,
    badgeBorder: theme.colors.border,
    badgeText: theme.colors.foreground,
    accent: theme.colors.accent,
    ring: theme.colors.ring,
    badgeFontSize: theme.fontSize.base,
    badgeRadius: theme.borderRadius.md,
    badgeGap: theme.spacing[1],
    badgePaddingX: theme.spacing[1.5],
    badgeBorderWidth: theme.borderWidth[1],
    badgeIconSize: theme.iconSize.xs,
    bleedTop: layoutValueAt(COMPOSER_PADDING_TOP, rt.breakpoint),
    bleedX: layoutValueAt(COMPOSER_PADDING_HORIZONTAL, rt.breakpoint),
    // The gap between the text surface and the toolbar row in MessageInput's frame.
    bleedBottom: theme.spacing[3],
  },
}));

function layoutValueAt(value: LayoutValue, breakpoint: string | undefined): number {
  return isCompactBreakpoint(breakpoint) ? value.xs : value.md;
}

export const ComposerEditor = forwardRef<ComposerEditorHandle, ComposerEditorProps>(
  function ComposerEditorWeb(props, ref) {
    return <ThemedTiptapEditor {...props} ref={ref} />;
  },
);

export type {
  ComposerEditorHandle,
  ComposerEditorKeyDownEvent,
  ComposerEditorProps,
  ComposerEditorSelection,
} from "./composer-editor-model";
