import type { ReactElement } from "react";
import type { LinkPillContent } from "react-native-enriched-markdown";
import type { MarkdownReferences } from "./markdown-context";

export interface ReferencePillsProps {
  markdown: string;
  linkRecognition: { text?: RegExp; inlineCode?: RegExp } | undefined;
  references: MarkdownReferences | null;
  children: (pills: Record<string, LinkPillContent> | undefined) => ReactElement;
}

/** Web draws chips in its link renderer (`inline-chip.web.tsx`); only native needs pills. */
export function ReferencePills({ children }: ReferencePillsProps): ReactElement {
  return children(undefined);
}
