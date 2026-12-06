import type { HostInstance } from "react-native";

/** iOS only (`native-editor-focus.ios.ts`); other platforms' editors are `TextInput`s or DOM. */
export function trackNativeEditorFocus(_editor: HostInstance): () => void {
  return () => {};
}
