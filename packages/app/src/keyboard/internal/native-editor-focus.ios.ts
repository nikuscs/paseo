import type { HostInstance } from "react-native";
import TextInputState from "react-native/Libraries/Components/TextInput/TextInputState";

/*
 * A native editor that is not a `TextInput` joins React Native's text input registry and focus
 * tracker the way `TextInput` does, so ScrollView's tap dismissal (`keyboardShouldPersistTaps`,
 * which checks `isTextInput`) and the chat's drag dismissal treat it like one. The public
 * `TextInput.State` lacks `registerInput`. The editor's native view must handle the `blur` view
 * command.
 */

/** Call once the editor's native view exists; returns the disposer for unmount. */
export function registerNativeEditor(editor: HostInstance): () => void {
  TextInputState.registerInput(editor);
  return () => {
    TextInputState.blurInput(editor);
    TextInputState.unregisterInput(editor);
  };
}

/** Call on focus; returns the disposer to call on blur. */
export function trackNativeEditorFocus(editor: HostInstance): () => void {
  TextInputState.focusInput(editor);
  return () => TextInputState.blurInput(editor);
}
