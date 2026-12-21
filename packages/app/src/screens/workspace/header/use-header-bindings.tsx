// What the full and compact headers both bind from the enclosing workspace.
import { useMemo, useSyncExternalStore } from "react";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useWorkspaceScriptActions } from "@/screens/workspace/scripts";
import type { WorkspaceHeaderWorkspaceActions } from "@/screens/workspace/workspace-header-menu";
import {
  WorkspaceHeaderProjectIcon,
  WorkspaceHeaderProjectRow,
} from "@/screens/workspace/workspace-header-project-row";
import {
  getWorkspaceDirectory,
  getWorkspaceScripts,
} from "@/screens/workspace/workspace-selectors";
import { useWorkspace } from "@/stores/session-store-hooks";
import { useWorkspaceRef, useWorkspaceScreenModel } from "@/workspace/context";
import type { WorkspaceHeaderFields } from "./header-fields";

/** The workspace actions both header menus list. */
export function useHeaderMenuActions({
  currentBranchName,
  showWorkspaceSetup,
  onOpenSetupTab,
}: {
  currentBranchName: string | null;
  showWorkspaceSetup: boolean;
  onOpenSetupTab: () => void;
}): WorkspaceHeaderWorkspaceActions {
  const { serverId, workspaceId } = useWorkspaceRef();
  const { commands, dialogs } = useWorkspaceScreenModel();
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const workspaceDirectory = getWorkspaceDirectory(useWorkspace(serverId, workspaceId));
  const canImport = Boolean(client && isConnected && workspaceDirectory);
  return useMemo(
    () => ({
      currentBranchName,
      showWorkspaceSetup,
      importAgentDisabled: !canImport,
      copyPathDisabled: !workspaceDirectory,
      onOpenImportSheet: dialogs.openImportSheet,
      onCopyWorkspacePath: commands.copy.workspacePath,
      onCopyBranchName: commands.copy.branchName,
      onOpenSetupTab,
    }),
    [
      currentBranchName,
      showWorkspaceSetup,
      canImport,
      workspaceDirectory,
      dialogs,
      commands,
      onOpenSetupTab,
    ],
  );
}

/** The project row under both headers' titles. */
export function useHeaderProjectRow({ subtitle, isSubtitleDistinct }: WorkspaceHeaderFields) {
  const { serverId } = useWorkspaceRef();
  return useMemo(
    () => (
      <WorkspaceHeaderProjectRow
        subtitle={subtitle}
        isSubtitleDistinct={isSubtitleDistinct}
        serverId={serverId}
      />
    ),
    [subtitle, isSubtitleDistinct, serverId],
  );
}

/** The project icon before both headers' titles, for the agent in the focused pane. */
export function useHeaderProjectIcon(
  { title, subtitle }: WorkspaceHeaderFields,
  agentId: string | undefined,
) {
  const { serverId, workspaceId } = useWorkspaceRef();
  return useMemo(
    () => (
      <WorkspaceHeaderProjectIcon
        serverId={serverId}
        workspaceId={workspaceId}
        agentId={agentId}
        fallbackLabel={subtitle || title}
      />
    ),
    [serverId, workspaceId, agentId, subtitle, title],
  );
}

/** What a header's scripts surface binds to: the full header's button or the compact menu's page. */
export function useHeaderScripts(liveTerminalIds: readonly string[]) {
  const { serverId, workspaceId } = useWorkspaceRef();
  const { commands, scripts } = useWorkspaceScreenModel();
  const operationsState = useSyncExternalStore(scripts.subscribe, scripts.getSnapshot);
  const client = useHostRuntimeClient(serverId);
  const actions = useWorkspaceScriptActions({
    operations: scripts,
    operationsState,
    client,
    serverId,
  });
  const workspaceScripts = getWorkspaceScripts(useWorkspace(serverId, workspaceId));
  return useMemo(
    () => ({
      actions,
      scripts: workspaceScripts,
      liveTerminalIds,
      onViewTerminal: scripts.viewTerminal,
      onOpenUrlInBrowserTab: commands.create.browserUrl,
    }),
    [actions, workspaceScripts, liveTerminalIds, scripts, commands],
  );
}
