// React Native's internal focus tracker, which ships without type declarations.
declare module "react-native/Libraries/Components/TextInput/TextInputState" {
  import type { HostInstance } from "react-native";

  const TextInputState: {
    registerInput(textField: HostInstance): void;
    unregisterInput(textField: HostInstance): void;
    focusInput(textField: HostInstance): void;
    blurInput(textField: HostInstance): void;
  };
  export default TextInputState;
}
