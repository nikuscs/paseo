import { useCallback, useMemo } from "react";
import { useWorkspaceLayoutTabs } from "@/screens/workspace/workspace-selectors";
import { closeWorkspaceTabs, selectWorkspaceEditorTabs } from "@/workspace-tabs/close";
import { useWorkspaceRef } from "@/workspace/context";

export interface CloseEditorTabs {
  canCloseEditorTabs: boolean;
  closeEditorTabs: () => Promise<void>;
}

/** "Close editor tabs" for the enclosing workspace: every closable tab that is not an agent or terminal, in any pane. */
export function useCloseEditorTabs(): CloseEditorTabs {
  const workspace = useWorkspaceRef();
  const { uiTabs } = useWorkspaceLayoutTabs(workspace.key);
  const editorTabIds = useMemo(
    () =>
      selectWorkspaceEditorTabs(
        uiTabs.map((tab) => ({
          key: tab.tabId,
          tabId: tab.tabId,
          kind: tab.target.kind,
          target: tab.target,
          pinned: tab.pinned,
        })),
      ).map((tab) => tab.tabId),
    [uiTabs],
  );
  const closeEditorTabs = useCallback(async () => {
    await closeWorkspaceTabs(workspace.key, editorTabIds, "editors");
  }, [editorTabIds, workspace.key]);
  return useMemo(
    () => ({ canCloseEditorTabs: editorTabIds.length > 0, closeEditorTabs }),
    [closeEditorTabs, editorTabIds.length],
  );
}
