import { createContext, useContext } from "react";
import type { LinkReferenceInput } from "./describe";

/**
 * What a reply's links need to be read as references: its commands and the host and workspace
 * its paths belong to. `null` (https-only text, such as plugin pages) keeps every link plain.
 */
export type MarkdownReferences = Pick<
  LinkReferenceInput,
  "commandNames" | "skillNames" | "serverId" | "workspaceRoot"
>;

export const MarkdownReferencesContext = createContext<MarkdownReferences | null>(null);

export function useMarkdownReferences(): MarkdownReferences | null {
  return useContext(MarkdownReferencesContext);
}
