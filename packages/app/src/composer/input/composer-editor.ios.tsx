import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import type { NativeSyntheticEvent } from "react-native";
import { StyleSheet as NativeStyleSheet } from "react-native";
import {
  EnrichedTextInput,
  type EnrichedInputStyle,
  type EnrichedTextInputInstance,
  type FocusEvent,
  type OnChangeHtmlEvent,
  type OnChangeSelectionEvent,
  type OnPasteImagesEvent,
} from "react-native-enriched-html";
import Storage from "expo-sqlite/kv-store";
import { withUnistyles } from "react-native-unistyles";
import type { ComposerBadgeSpec, ComposerTextRange } from "@/composer/mentions";
import type { NativePastedFile } from "@/composer/native-pasted-image";
import { reportNativeUserActivity } from "@/hooks/native-user-activity";
import { trackNativeEditorFocus } from "@/keyboard";
import type { Theme } from "@/styles/theme";
import { composerLineHeight } from "@/composer/badge-pill";
import {
  createBadgeMemory,
  type ComposerEditorHandle,
  type ComposerEditorProps,
  type ComposerEditorSelection,
} from "./composer-editor-model";
import { badgeForSnapshot, useBadgeSnapshots } from "./native-badge-snapshots";
import {
  badgeTextRanges,
  displayToTextOffset,
  replaceTextRange,
  segmentsFromHtml,
  segmentsFromPlainText,
  segmentsToHtml,
  serializeSegments,
  textToDisplayOffset,
  type NativeComposerSegment,
} from "./native-composer-document";

// Badges by the text they send, kept across launches so a restored draft shows the same badges
// (icons included) and its commands as badges.
const badgeMemory = createBadgeMemory({
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
});

function badgesIn(segments: readonly NativeComposerSegment[]): ComposerBadgeSpec[] {
  return segments.flatMap((segment) => (segment.type === "badge" ? [segment.spec] : []));
}

function pastedFiles(event: NativeSyntheticEvent<OnPasteImagesEvent>): NativePastedFile[] {
  return event.nativeEvent.images.map((image) => ({
    fileName: image.uri.split("/").pop() ?? "image",
    fileSize: 0,
    type: image.type,
    uri: image.uri,
  }));
}

interface ComposerEditorNativeProps extends ComposerEditorProps {
  placeholderTextColor: string;
  /** Web's composer line height, so badges have the same room above and below. */
  lineHeight: number;
  themeName: string;
}

/**
 * The composer on iOS: a native rich input whose badges are snapshots of the same
 * pill web shows (see `native-badge-snapshots.tsx`). The input speaks HTML in displayed
 * characters; `native-composer-document.ts` maps that to the text a message sends.
 */
const ComposerEditorNative = forwardRef<ComposerEditorHandle, ComposerEditorNativeProps>(
  function ComposerEditorNative(
    {
      initialValue = "",
      onChangeText,
      onSelectionChange,
      onFocus,
      onBlur,
      onPasteImages,
      placeholder,
      placeholderTextColor,
      accessibilityLabel,
      editable,
      scrollEnabled,
      submitBehavior,
      autoFocus,
      style,
      testID,
      lineHeight,
      themeName,
    },
    ref,
  ) {
    const inputRef = useRef<EnrichedTextInputInstance>(null);
    const segmentsRef = useRef<NativeComposerSegment[]>(
      segmentsFromPlainText(initialValue, badgeMemory.badges),
    );
    const textRef = useRef(serializeSegments(segmentsRef.current));
    // Native selection, in displayed characters.
    const displaySelectionRef = useRef({ start: 0, end: 0 });
    const focusedRef = useRef(false);
    // A later write supersedes one still waiting for its snapshots.
    const writeRevisionRef = useRef(0);
    const snapshots = useBadgeSnapshots(themeName);
    const { ensure, image } = snapshots;

    const callbacksRef = useRef({ onChangeText, onSelectionChange });
    callbacksRef.current = { onChangeText, onSelectionChange };

    const textSelection = useCallback((): ComposerEditorSelection => {
      const { start, end } = displaySelectionRef.current;
      return {
        start: displayToTextOffset(segmentsRef.current, start),
        end: displayToTextOffset(segmentsRef.current, end),
      };
    }, []);

    const publish = useCallback(() => {
      const text = serializeSegments(segmentsRef.current);
      if (text !== textRef.current) {
        textRef.current = text;
        callbacksRef.current.onChangeText?.(text);
      }
      callbacksRef.current.onSelectionChange?.(textSelection());
    }, [textSelection]);

    /** Shows a document once its badges have snapshots; `caret` is a sent-text offset. */
    const write = useCallback(
      async (
        next: () => NativeComposerSegment[] | null,
        caret?: (segments: NativeComposerSegment[]) => number,
      ) => {
        const revision = ++writeRevisionRef.current;
        const preview = next();
        if (preview) await ensure(badgesIn(preview));
        if (revision !== writeRevisionRef.current) return;
        // Recompute against the document as it is now: typing may have landed meanwhile.
        const segments = next();
        if (!segments) return;
        segmentsRef.current = segments;
        inputRef.current?.setValue(segmentsToHtml(segments, image));
        if (caret) {
          const offset = textToDisplayOffset(segments, caret(segments));
          displaySelectionRef.current = { start: offset, end: offset };
          inputRef.current?.setSelection(offset, offset);
        }
        publish();
      },
      [ensure, image, publish],
    );

    const writeText = useCallback(
      (text: string, selection?: ComposerEditorSelection) => {
        const segments = segmentsFromPlainText(text, badgeMemory.badges);
        void write(() => segments, selection ? () => selection.start : undefined);
      },
      [write],
    );

    // Initial draft, and every theme change: snapshots are per theme.
    useEffect(() => {
      writeText(serializeSegments(segmentsRef.current));
    }, [themeName, writeText]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => inputRef.current?.focus(),
        blur: () => inputRef.current?.blur(),
        isFocused: () => focusedRef.current,
        getText: () => serializeSegments(segmentsRef.current),
        getSelection: textSelection,
        replaceText: writeText,
        setSelection: (selection) => {
          const start = textToDisplayOffset(segmentsRef.current, selection.start);
          const end = textToDisplayOffset(segmentsRef.current, selection.end);
          displaySelectionRef.current = { start, end };
          inputRef.current?.setSelection(start, end);
        },
        reset: () => writeText(""),
        getNativeRef: () => inputRef.current,
        insertBadge: (range: ComposerTextRange, badge: ComposerBadgeSpec, appendSpace = true) => {
          badgeMemory.remember(badge);
          const replaced = serializeSegments(segmentsRef.current).slice(range.start, range.end);
          const insert: NativeComposerSegment[] = [{ type: "badge", spec: badge }];
          if (appendSpace) insert.push({ type: "text", text: " " });
          let caret = range.start;
          void write(
            () => {
              const current = segmentsRef.current;
              // The trigger the badge replaces must still be there.
              if (serializeSegments(current).slice(range.start, range.end) !== replaced) {
                return null;
              }
              const result = replaceTextRange(current, range, insert);
              caret = result.caret;
              return result.segments;
            },
            () => caret,
          );
        },
        getBadgeRanges: () => badgeTextRanges(segmentsRef.current),
      }),
      [textSelection, write, writeText],
    );

    const handleChangeHtml = useCallback(
      (event: NativeSyntheticEvent<OnChangeHtmlEvent>) => {
        segmentsRef.current = segmentsFromHtml(event.nativeEvent.value, badgeForSnapshot);
        // Soft and hardware keyboards type without touching the app's root view.
        reportNativeUserActivity();
        publish();
      },
      [publish],
    );

    const handleChangeSelection = useCallback(
      (event: NativeSyntheticEvent<OnChangeSelectionEvent>) => {
        const { start, end } = event.nativeEvent;
        displaySelectionRef.current = { start, end };
        callbacksRef.current.onSelectionChange?.(textSelection());
      },
      [textSelection],
    );

    // Registers the editor with React Native's focus tracker while focused, so a tap on the chat
    // or a dismissing drag closes the keyboard as it does for a TextInput.
    const releaseFocusRef = useRef<(() => void) | null>(null);
    const releaseFocus = useCallback(() => {
      releaseFocusRef.current?.();
      releaseFocusRef.current = null;
    }, []);
    useEffect(() => releaseFocus, [releaseFocus]);

    const handleFocus = useCallback(
      (event: FocusEvent) => {
        focusedRef.current = true;
        releaseFocus();
        releaseFocusRef.current = trackNativeEditorFocus(event.currentTarget);
        onFocus?.();
      },
      [onFocus, releaseFocus],
    );

    const handleBlur = useCallback(() => {
      focusedRef.current = false;
      releaseFocus();
      onBlur?.();
    }, [onBlur, releaseFocus]);

    const handlePasteImages = useCallback(
      (event: NativeSyntheticEvent<OnPasteImagesEvent>) => onPasteImages?.(pastedFiles(event)),
      [onPasteImages],
    );

    // The composer's text style is a subset the rich input supports.
    const inputStyle = useMemo(
      () => ({ ...(NativeStyleSheet.flatten(style) as EnrichedInputStyle), lineHeight }),
      [lineHeight, style],
    );

    return (
      <>
        {snapshots.renderer}
        <EnrichedTextInput
          ref={inputRef}
          testID={testID}
          accessibilityLabel={accessibilityLabel}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor}
          editable={editable}
          scrollEnabled={scrollEnabled}
          submitBehavior={submitBehavior}
          autoFocus={autoFocus}
          style={inputStyle}
          // Plain text only: no Markdown-style shortcuts, link styling or @ mentions.
          textShortcuts={[]}
          linkRegex={null}
          mentionIndicators={[]}
          onChangeHtml={handleChangeHtml}
          onChangeSelection={handleChangeSelection}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPasteImages={onPasteImages ? handlePasteImages : undefined}
        />
      </>
    );
  },
);

export const ComposerEditor = withUnistyles(ComposerEditorNative, (theme: Theme, rt) => ({
  placeholderTextColor: theme.colors.foregroundExtraMuted,
  lineHeight: composerLineHeight(theme),
  themeName: rt.themeName ?? "default",
}));

export type {
  ComposerEditorHandle,
  ComposerEditorKeyDownEvent,
  ComposerEditorProps,
  ComposerEditorSelection,
} from "./composer-editor-model";
