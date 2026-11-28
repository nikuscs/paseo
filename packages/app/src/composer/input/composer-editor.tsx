import React, { forwardRef, useCallback, useImperativeHandle, useRef } from "react";
import type { NativeSyntheticEvent, TextInputSelectionChangeEventData } from "react-native";
import { withUnistyles } from "react-native-unistyles";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import type { ComposerEditorHandle, ComposerEditorProps } from "./composer-editor-model";

const ThemedEditingTextInput = withUnistyles(EditingTextInput, (theme) => ({
  placeholderTextColor: theme.colors.foregroundExtraMuted,
}));

export const ComposerEditor = forwardRef<ComposerEditorHandle, ComposerEditorProps>(
  function ComposerEditorNative(
    {
      initialValue,
      onChangeText,
      onSelectionChange,
      onFocus,
      onBlur,
      onPasteImages,
      onPasteError,
      placeholder,
      accessibilityLabel,
      editable,
      scrollEnabled,
      autoFocus,
      style,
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
        replaceText: (nextText, selection) => {
          if (selection) selectionRef.current = selection;
          inputRef.current?.replaceText(nextText, selection);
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

    return (
      <ThemedEditingTextInput
        ref={inputRef}
        dataSet={dataSet}
        testID={testID}
        initialValue={initialValue}
        onChangeText={onChangeText}
        onSelectionChange={handleSelectionChange}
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
        multiline
      />
    );
  },
);

export type {
  ComposerEditorHandle,
  ComposerEditorKeyDownEvent,
  ComposerEditorProps,
  ComposerEditorSelection,
} from "./composer-editor-model";
