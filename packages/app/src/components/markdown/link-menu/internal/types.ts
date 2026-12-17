import type {
  AssistantFileLinkInspection,
  AssistantFileLinkPath,
  AssistantFileLinkSource,
} from "@/assistant-file-links";
import type { ChipActionTarget } from "@/reference-chip";
import type { WorkspaceFileScope } from "@/workspace/file-actions";

export interface Point {
  x: number;
  y: number;
}

export interface LinkMenuLink {
  url: string;
  sourceType?: "markdown" | "text" | "inline-code";
}

export type LinkMenuWorkspace = WorkspaceFileScope;

type PathInspection = Extract<AssistantFileLinkInspection, { kind: "path" }>;

export type LinkMenuLinkKind = "web" | "external-protocol" | "internal";

/** What a link in Markdown leads to. */
export type LinkMenuSubject =
  | { kind: "link"; linkKind: LinkMenuLinkKind; url: string; workspace: LinkMenuWorkspace | null }
  | { kind: "chip"; target: ChipActionTarget; serverId: string | null }
  | {
      kind: "path";
      source: AssistantFileLinkSource;
      inspection: PathInspection;
      workspace: LinkMenuWorkspace;
    };

export type OpenedLink =
  | Extract<LinkMenuSubject, { kind: "link" }>
  | Extract<LinkMenuSubject, { kind: "chip" }>
  | (Extract<LinkMenuSubject, { kind: "path" }> & {
      lookup: Promise<AssistantFileLinkPath | null>;
      /** Null while the host is being asked, and when nothing matches. */
      found: AssistantFileLinkPath | null;
    });
