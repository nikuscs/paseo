import type { HostInstance } from "react-native";
import TextInputState from "react-native/Libraries/Components/TextInput/TextInputState";

/**
 * Enrolls a focused native editor that is not a `TextInput` in React Native's text input
 * registry and focus tracker, so ScrollView's tap dismissal (`keyboardShouldPersistTaps`) and
 * the chat's drag dismissal blur it like a `TextInput`. The public `TextInput.State` lacks
 * `registerInput`, which ScrollView checks through `isTextInput`. The editor's native view must
 * handle the `blur` view command. Returns the disposer to call on blur or unmount.
 */
export function trackNativeEditorFocus(editor: HostInstance): () => void {
  TextInputState.registerInput(editor);
  TextInputState.focusInput(editor);
  return () => {
    TextInputState.blurInput(editor);
    TextInputState.unregisterInput(editor);
  };
}
