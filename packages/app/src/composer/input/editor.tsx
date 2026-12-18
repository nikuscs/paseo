import React, { forwardRef, useCallback, useImperativeHandle, useRef } from "react";
import type { NativeSyntheticEvent, TextInputSelectionChangeEventData } from "react-native";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import {
  keyDownEventFromKeyPress,
  type ComposerEditorHandle,
  type ComposerEditorProps,
  type EditorKeyPressEvent,
} from "./editor-model";

/** A plain text composer: Android and GPUI. iOS has the rich one (`editor.ios.tsx`). */
export const ComposerEditor = forwardRef<ComposerEditorHandle, ComposerEditorProps>(
  function ComposerEditorPlain(
    {
      initialValue,
      onChangeText,
      onSelectionChange,
      onKeyDown,
      onFocus,
      onBlur,
      onPasteImages,
      onPasteError,
      placeholder,
      accessibilityLabel,
      editable,
      scrollEnabled,
      submitBehavior,
      autoFocus,
      style,
      androidIntrinsicHeight,
      textAlignVertical,
      dataSet,
      testID,
    },
    ref,
  ) {
    const inputRef = useRef<EditingTextInputHandle | null>(null);
    const selectionRef = useRef({ start: 0, end: 0 });

    useImperativeHandle(
      ref,
      () => ({
        focus: () => inputRef.current?.focus(),
        blur: () => inputRef.current?.blur(),
        isFocused: () => inputRef.current?.isFocused() ?? false,
        getText: () => inputRef.current?.getText() ?? "",
        getSelection: () => selectionRef.current,
        replaceText: (nextText, selection, options) => {
          if (selection) selectionRef.current = selection;
          inputRef.current?.replaceText(nextText, selection, options);
        },
        setSelection: (selection) => {
          selectionRef.current = selection;
          inputRef.current?.setSelection(selection);
        },
        reset: () => {
          selectionRef.current = { start: 0, end: 0 };
          inputRef.current?.reset();
        },
        getNativeRef: () => inputRef.current?.getNativeRef() ?? null,
      }),
      [],
    );

    const handleSelectionChange = useCallback(
      (event: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
        const start = event.nativeEvent.selection?.start ?? 0;
        const end = event.nativeEvent.selection?.end ?? start;
        selectionRef.current = { start, end };
        onSelectionChange?.({ start, end });
      },
      [onSelectionChange],
    );

    const handleKeyPress = useCallback(
      (event: EditorKeyPressEvent) => onKeyDown?.(keyDownEventFromKeyPress(event)),
      [onKeyDown],
    );

    return (
      <EditingTextInput
        ref={inputRef}
        placeholderTone="extraMuted"
        dataSet={dataSet}
        testID={testID}
        initialValue={initialValue}
        onChangeText={onChangeText}
        onSelectionChange={handleSelectionChange}
        onKeyPress={onKeyDown ? handleKeyPress : undefined}
        onFocus={onFocus}
        onBlur={onBlur}
        onPasteImages={onPasteImages}
        onPasteError={onPasteError}
        placeholder={placeholder}
        accessibilityLabel={accessibilityLabel}
        editable={editable}
        scrollEnabled={scrollEnabled}
        autoFocus={autoFocus}
        style={style}
        androidIntrinsicHeight={androidIntrinsicHeight}
        textAlignVertical={textAlignVertical}
        multiline
        submitBehavior={submitBehavior}
      />
    );
  },
);

/** The draft as it wraps on screen; this editor shows tags as typed. */
export function composerLayoutText(text: string): string {
  return text;
}

export type {
  ComposerEditorHandle,
  ComposerEditorKeyDownEvent,
  ComposerEditorProps,
  ComposerEditorSelection,
  InsertBadgesOptions,
} from "./editor-model";
