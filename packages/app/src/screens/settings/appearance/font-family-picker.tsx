import type { ReactElement } from "react";

export interface FontFamilyPickerProps {
  title: string;
  accessibilityLabel: string;
  defaultFamily: string;
  selectedFamily: string;
  families: readonly string[];
  requireMonospace?: boolean;
  initialOpen?: boolean;
  onSelect: (family: string) => void;
}

// Local font enumeration is web/Electron-only; native renders the text input fallback.
export function FontFamilyPicker(_props: FontFamilyPickerProps): ReactElement | null {
  return null;
}
