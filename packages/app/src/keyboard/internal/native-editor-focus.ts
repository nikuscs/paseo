import type { HostInstance } from "react-native";

// iOS only (`native-editor-focus.ios.ts`): other platforms' editors are `TextInput`s or the DOM.

export function registerNativeEditor(_editor: HostInstance): () => void {
  return () => {};
}

export function trackNativeEditorFocus(_editor: HostInstance): () => void {
  return () => {};
}
