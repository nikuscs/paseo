import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LayoutChangeEvent, NativeSyntheticEvent } from "react-native";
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
import { withUnistyles } from "react-native-unistyles";
import type { ComposerBadgeSpec, ComposerTextRange } from "@/composer/mentions";
import { reportNativeUserActivity } from "@/hooks/native-user-activity";
import { registerNativeEditor, trackNativeEditorFocus } from "@/keyboard";
import type { Theme } from "@/styles/theme";
import { composerLineHeight } from "@/reference-chip";
import {
  type ComposerEditorHandle,
  type ComposerEditorProps,
  type ComposerEditorSelection,
} from "./editor-model";
import { badgeMemory } from "./badge-memory";
import { useMentionRevision } from "@/plugins/mentions";
import { badgeForSnapshot, useBadgeSnapshots } from "@/reference-chip/snapshots";
import {
  badgeTextRanges,
  displayToTextOffset,
  replaceTextRange,
  segmentsFromHtml,
  segmentsFromPlainText,
  segmentsLayoutText,
  segmentsToHtml,
  serializeSegments,
  textToDisplayOffset,
  type NativeComposerSegment,
} from "./native-document";

function badgesIn(segments: readonly NativeComposerSegment[]): ComposerBadgeSpec[] {
  return segments.flatMap((segment) => (segment.type === "badge" ? [segment.spec] : []));
}

interface ComposerEditorNativeProps extends ComposerEditorProps {
  placeholderTextColor: string;
  /** Web's composer line height, so badges have the same room above and below. */
  lineHeight: number;
  /** Everything that changes how a badge renders; a new look re-snapshots the badges. */
  badgeLook: string;
}

function textAsBadgesMissing(
  segments: readonly NativeComposerSegment[],
  missing: readonly ComposerBadgeSpec[],
): NativeComposerSegment[] {
  return segments.map((segment) =>
    segment.type === "badge" && missing.includes(segment.spec)
      ? { type: "text", text: segment.spec.text }
      : segment,
  );
}

/**
 * The composer on iOS: a native rich input whose badges are snapshots of the same
 * chip web shows (see `reference-chip/snapshots.tsx`). The input speaks HTML in displayed
 * characters; `native-document.ts` maps that to the text a message sends.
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
      badgeLook,
    },
    ref,
  ) {
    const inputRef = useRef<EnrichedTextInputInstance>(null);
    // Keep `badgeLook` free of `mentionRevision` so untouched chips reuse their cached PNGs;
    // `snapshotKey` already hashes `decorateBadge(badge).customIcon`.
    const mentionRevision = useMentionRevision();
    const snapshots = useBadgeSnapshots(badgeLook);
    const { missing, ensure, image } = snapshots;

    const [initial] = useState(() => {
      const segments = segmentsFromPlainText(initialValue, badgeMemory.badges);
      const absent = missing(badgesIn(segments));
      // Badges without a snapshot show as their text until the snapshot lands.
      return {
        segments,
        absent,
        html: segmentsToHtml(textAsBadgesMissing(segments, absent), image),
      };
    });
    const segmentsRef = useRef<NativeComposerSegment[]>(initial.segments);
    // The last text reported through onChangeText.
    const textRef = useRef(serializeSegments(initial.segments));
    // Native selection, in displayed characters.
    const displaySelectionRef = useRef({ start: 0, end: 0 });
    const focusedRef = useRef(false);
    // Bumped by every whole-document write and by typing: a document write still waiting for
    // snapshots is dropped once either happens.
    const documentRevisionRef = useRef(0);
    // Texts written programmatically since the user last typed. The native input echoes each
    // write through onChangeHtml; an echo that arrives late must not undo a later write.
    const writtenTextsRef = useRef(new Set<string>());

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

    /**
     * Shows a document whose badges all have snapshots and places the selection (sent-text
     * offsets). Programmatic writes report no text change, like web and `EditingTextInput`.
     */
    // Snapshot URIs last written to the native input, so a plugin update only rewrites when
    // at least one chip in this composer actually changed icon.
    const appliedUrisRef = useRef<readonly (string | null)[]>(
      badgesIn(initial.segments).map((badge) =>
        initial.absent.includes(badge) ? null : image(badge).uri,
      ),
    );
    const apply = useCallback(
      (
        segments: NativeComposerSegment[],
        selection: ComposerEditorSelection,
        reportsTextChange: boolean,
      ) => {
        segmentsRef.current = segments;
        const text = serializeSegments(segments);
        writtenTextsRef.current.add(text);
        if (!reportsTextChange) textRef.current = text;
        appliedUrisRef.current = badgesIn(segments).map((badge) =>
          missing([badge]).length === 0 ? image(badge).uri : null,
        );
        inputRef.current?.setValue(segmentsToHtml(segments, image));
        const start = textToDisplayOffset(segments, selection.start);
        const end = textToDisplayOffset(segments, selection.end);
        displaySelectionRef.current = { start, end };
        inputRef.current?.setSelection(start, end);
        publish();
      },
      [image, missing, publish],
    );

    /** Replaces the whole document: at once when its snapshots exist, else once they land. */
    const writeDocument = useCallback(
      (segments: NativeComposerSegment[], selection?: ComposerEditorSelection) => {
        const revision = ++documentRevisionRef.current;
        const end = serializeSegments(segments).length;
        const placed = selection ?? { start: end, end };
        const absent = missing(badgesIn(segments));
        if (absent.length === 0) {
          apply(segments, placed, false);
          return;
        }
        const applyWhenReady = async () => {
          // A failed capture shows those badges as their text.
          const ready = await ensure(absent).then(
            () => segments,
            () => textAsBadgesMissing(segments, absent),
          );
          if (revision === documentRevisionRef.current) apply(ready, placed, false);
        };
        void applyWhenReady();
      },
      [apply, ensure, missing],
    );

    // Badges of the initial draft that had no snapshot yet, new looks (theme, font), and
    // plugin decoration updates that changed an active chip's snapshot.
    const appliedLookRef = useRef(badgeLook);
    const pendingInitialAbsentRef = useRef(initial.absent.length > 0);
    useEffect(() => {
      const lookChanged = appliedLookRef.current !== badgeLook;
      appliedLookRef.current = badgeLook;
      const needsInitial = pendingInitialAbsentRef.current;
      pendingInitialAbsentRef.current = false;
      const currentBadges = badgesIn(segmentsRef.current);
      if (currentBadges.length === 0) return;
      const currentUris = currentBadges.map((badge) =>
        missing([badge]).length === 0 ? image(badge).uri : null,
      );
      const urisChanged =
        currentUris.length !== appliedUrisRef.current.length ||
        currentUris.some((uri, index) => uri !== appliedUrisRef.current[index]);
      if (!lookChanged && !urisChanged && !needsInitial) return;
      writeDocument(segmentsRef.current, lookChanged || urisChanged ? textSelection() : undefined);
      // `mentionRevision` triggers the re-check when a plugin updates icons.
    }, [badgeLook, image, mentionRevision, missing, textSelection, writeDocument]);

    const insertBadges = useCallback(
      (
        range: ComposerTextRange,
        badges: readonly ComposerBadgeSpec[],
        options?: { prependSpace?: boolean; appendSpace?: boolean },
      ) => {
        if (badges.length === 0) return;
        const normalizedRange = {
          start: Math.min(range.start, range.end),
          end: Math.max(range.start, range.end),
        };
        const appendSpace = options?.appendSpace ?? true;
        const prependSpace = options?.prependSpace ?? false;
        for (const badge of badges) badgeMemory.remember(badge);
        const requestedText = serializeSegments(segmentsRef.current);
        const trigger = requestedText.slice(normalizedRange.start, normalizedRange.end);
        const run = () => {
          const current = segmentsRef.current;
          const text = serializeSegments(current);
          // The trigger the badge replaces must still be there.
          if (text.slice(normalizedRange.start, normalizedRange.end) !== trigger) return;
          const insert: NativeComposerSegment[] = [];
          if (
            prependSpace &&
            normalizedRange.start > 0 &&
            !/[\s([{"']$/.test(text.slice(0, normalizedRange.start))
          ) {
            insert.push({ type: "text", text: " " });
          }
          badges.forEach((badge, index) => {
            if (index > 0) insert.push({ type: "text", text: " " });
            insert.push({ type: "badge", spec: badge });
          });
          if (appendSpace && !/^\s/.test(text.slice(normalizedRange.end))) {
            insert.push({ type: "text", text: " " });
          }
          const result = replaceTextRange(current, normalizedRange, insert);
          let caret = result.caret;
          if (text !== requestedText) {
            // Typing went on while the snapshot rendered: keep the user's caret where it was.
            const { start } = textSelection();
            const shift = serializeSegments(result.segments).length - text.length;
            caret = start >= normalizedRange.end ? start + shift : start;
          }
          apply(result.segments, { start: caret, end: caret }, true);
        };
        const absent = missing(badges);
        if (absent.length === 0) {
          run();
          return;
        }
        // A failed capture leaves the typed trigger in place.
        void ensure(absent).then(run, () => {});
      },
      [apply, ensure, missing, textSelection],
    );

    const insertBadge = useCallback(
      (range: ComposerTextRange, badge: ComposerBadgeSpec, appendSpace = true) => {
        insertBadges(range, [badge], { appendSpace });
      },
      [insertBadges],
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          inputRef.current?.focus();
          // Native focus lands asynchronously; report it now, as TextInput does.
          if (editable !== false) focusedRef.current = true;
        },
        blur: () => inputRef.current?.blur(),
        isFocused: () => focusedRef.current,
        getText: () => serializeSegments(segmentsRef.current),
        getSelection: textSelection,
        replaceText: (text, selection) =>
          writeDocument(segmentsFromPlainText(text, badgeMemory.badges), selection),
        setSelection: (selection) => {
          const start = textToDisplayOffset(segmentsRef.current, selection.start);
          const end = textToDisplayOffset(segmentsRef.current, selection.end);
          displaySelectionRef.current = { start, end };
          inputRef.current?.setSelection(start, end);
        },
        reset: () => writeDocument([], { start: 0, end: 0 }),
        getNativeRef: () => inputRef.current,
        insertBadge,
        insertBadges,
        getBadgeRanges: () => badgeTextRanges(segmentsRef.current),
      }),
      [editable, insertBadge, insertBadges, textSelection, writeDocument],
    );

    const handleChangeHtml = useCallback(
      (event: NativeSyntheticEvent<OnChangeHtmlEvent>) => {
        const segments = segmentsFromHtml(event.nativeEvent.value, badgeForSnapshot);
        const text = serializeSegments(segments);
        if (text === serializeSegments(segmentsRef.current)) {
          // The echo of a write (or a change that keeps the text): adopt the native structure.
          segmentsRef.current = segments;
          return;
        }
        // A late echo of an earlier write, already replaced by a later one.
        if (writtenTextsRef.current.has(text)) return;
        writtenTextsRef.current.clear();
        documentRevisionRef.current += 1;
        segmentsRef.current = segments;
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

    // React Native's text input registry and focus tracker see the editor as a TextInput, so a
    // tap on the chat or a dismissing drag closes the keyboard.
    const unregisterRef = useRef<(() => void) | null>(null);
    const releaseFocusRef = useRef<(() => void) | null>(null);
    const releaseFocus = useCallback(() => {
      releaseFocusRef.current?.();
      releaseFocusRef.current = null;
    }, []);
    useEffect(
      () => () => {
        releaseFocus();
        unregisterRef.current?.();
      },
      [releaseFocus],
    );

    const handleLayout = useCallback((event: LayoutChangeEvent) => {
      unregisterRef.current ??= registerNativeEditor(event.currentTarget);
    }, []);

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
      (event: NativeSyntheticEvent<OnPasteImagesEvent>) =>
        onPasteImages?.(
          event.nativeEvent.images.map((pasted) => ({
            fileName: pasted.uri.split("/").pop() ?? "image",
            fileSize: 0,
            type: pasted.type,
            uri: pasted.uri,
          })),
        ),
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
          defaultValue={initial.html}
          // Plain text only: no Markdown-style shortcuts, link styling or @ mentions.
          textShortcuts={[]}
          linkRegex={null}
          mentionIndicators={[]}
          onLayout={handleLayout}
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

/** The draft as it wraps on screen, where badges are pills rather than their tags. */
export function composerLayoutText(text: string): string {
  return segmentsLayoutText(segmentsFromPlainText(text, badgeMemory.badges));
}

export const ComposerEditor = withUnistyles(ComposerEditorNative, (theme: Theme, rt) => ({
  placeholderTextColor: theme.colors.foregroundExtraMuted,
  lineHeight: composerLineHeight(theme),
  badgeLook: JSON.stringify([
    rt.themeName,
    theme.fontSize.sm,
    theme.fontSize.content,
    theme.fontFamily.ui,
  ]),
}));

export type {
  ComposerEditorHandle,
  ComposerEditorKeyDownEvent,
  ComposerEditorProps,
  ComposerEditorSelection,
  InsertBadgesOptions,
} from "./editor-model";
