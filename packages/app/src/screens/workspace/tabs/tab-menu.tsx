import React, { Fragment, useCallback, useMemo } from "react";
import { Text } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ArrowLeftToLine from "lucide-react-native/icons/arrow-left-to-line";
import ArrowRightToLine from "lucide-react-native/icons/arrow-right-to-line";
import Copy from "lucide-react-native/icons/copy";
import CopyX from "lucide-react-native/icons/copy-x";
import MessageSquarePlus from "lucide-react-native/icons/message-square-plus";
import PanelTopClose from "lucide-react-native/icons/panel-top-close";
import Pencil from "lucide-react-native/icons/pencil";
import Pin from "lucide-react-native/icons/pin";
import PinOff from "lucide-react-native/icons/pin-off";
import RotateCw from "lucide-react-native/icons/rotate-cw";
import X from "lucide-react-native/icons/x";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import { useAddAgentToChat } from "@/composer/use-add-to-chat";
import { useFilePanelOpenWithMenu } from "@/file-panels";
import type { TabMenuContext } from "@/screens/workspace/tabs/tab-strip";
import { useCloseEditorTabs } from "@/screens/workspace/tabs/use-close-editor-tabs";
import { FileTabMenu } from "@/screens/workspace/use-file-tab-menu";
import {
  buildWorkspaceDesktopTabActions,
  type WorkspaceTabMenuEntry,
  type WorkspaceTabMenuLabels,
} from "@/screens/workspace/workspace-tab-menu";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import type { Theme } from "@/styles/theme";
import { useWorkspaceRef, useWorkspaceScreenModel } from "@/workspace/context";
import type { WorkspaceRef } from "@/workspace/ref";

const DROPDOWN_WIDTH = 220;

const ThemedX = withUnistyles(X);
const ThemedCopy = withUnistyles(Copy);
const ThemedMessageSquarePlus = withUnistyles(MessageSquarePlus);
const ThemedPanelTopClose = withUnistyles(PanelTopClose);
const ThemedPin = withUnistyles(Pin);
const ThemedPinOff = withUnistyles(PinOff);
const ThemedRotateCw = withUnistyles(RotateCw);
const ThemedArrowLeftToLine = withUnistyles(ArrowLeftToLine);
const ThemedArrowRightToLine = withUnistyles(ArrowRightToLine);
const ThemedCopyX = withUnistyles(CopyX);
const ThemedPencil = withUnistyles(Pencil);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

interface TabMenuProps extends TabMenuContext {
  tab: WorkspaceTabDescriptor;
  /** Scopes "close to the left / right / others". Without it, the tab's own pane. */
  paneId: string | undefined;
  onReloadAgent: (agentId: string) => Promise<void>;
}

/** The context menu of one workspace tab. */
export function TabMenu({
  tab,
  paneId,
  index,
  tabCount,
  dismissHover,
  onReloadAgent,
}: TabMenuProps) {
  const { t } = useTranslation();
  const workspace = useWorkspaceRef();
  const { commands, dialogs } = useWorkspaceScreenModel();
  const labels = useMemo<WorkspaceTabMenuLabels>(
    () => ({
      addToChat: t("workspace.tabs.menu.addToChat"),
      copyResumeCommand: t("workspace.tabs.menu.copyResumeCommand"),
      copyAgentId: t("workspace.tabs.menu.copyAgentId"),
      copyTerminalId: t("workspace.tabs.menu.copyTerminalId"),
      rename: t("workspace.tabs.menu.rename"),
      pin: t("workspace.tabs.menu.pin"),
      unpin: t("workspace.tabs.menu.unpin"),
      closeAbove: t("workspace.tabs.menu.closeAbove"),
      closeBelow: t("workspace.tabs.menu.closeBelow"),
      closeLeft: t("workspace.tabs.menu.closeLeft"),
      closeRight: t("workspace.tabs.menu.closeRight"),
      closeOthers: t("workspace.tabs.menu.closeOthers"),
      closeEditorTabs: t("workspace.tabs.menu.closeEditorTabs"),
      reloadAgent: t("workspace.tabs.menu.reloadAgent"),
      reloadAgentTooltip: t("workspace.tabs.menu.reloadAgentTooltip"),
      close: t("workspace.tabs.menu.close"),
    }),
    [t],
  );
  const handleRename = useCallback(
    (renamed: WorkspaceTabDescriptor) => {
      dismissHover();
      dialogs.openRenameTab(renamed);
    },
    [dialogs, dismissHover],
  );
  const { canCloseEditorTabs, closeEditorTabs } = useCloseEditorTabs();
  const handleTogglePin = useCallback(
    (tabId: string) => useWorkspaceLayoutStore.getState().toggleTabPinned(workspace.key, tabId),
    [workspace.key],
  );
  const handleAddToChat = useAddAgentToChat(
    workspace,
    tab.target.kind === "agent" ? tab.target.agentId : null,
  );
  const { contextMenuTestId, menuEntries } = useMemo(
    () =>
      buildWorkspaceDesktopTabActions({
        tab,
        onTogglePin: handleTogglePin,
        index,
        tabCount,
        onCopyResumeCommand: commands.copy.resumeCommand,
        onCopyAgentId: commands.copy.agentId,
        onCopyTerminalId: commands.copy.terminalId,
        onReloadAgent,
        onAddToChat: handleAddToChat,
        onRenameTab: handleRename,
        onCloseTab: commands.tabs.close,
        onCloseTabsToLeft: (tabId) => commands.tabs.closeToLeft(tabId, paneId),
        onCloseTabsToRight: (tabId) => commands.tabs.closeToRight(tabId, paneId),
        onCloseOtherTabs: (tabId) => commands.tabs.closeOthers(tabId, paneId),
        onCloseEditorTabs: closeEditorTabs,
        canCloseEditorTabs,
        labels,
      }),
    [
      canCloseEditorTabs,
      closeEditorTabs,
      commands,
      handleAddToChat,
      handleRename,
      handleTogglePin,
      index,
      labels,
      onReloadAgent,
      paneId,
      tab,
      tabCount,
    ],
  );
  const content = { workspace, tab, testId: contextMenuTestId, entries: menuEntries };

  if (menuEntries.some((entry) => entry.kind === "file-panel-open-with")) {
    return <FileTabMenuContent {...content} />;
  }
  return renderTabMenuContent(content);
}

interface TabMenuContentProps {
  workspace: WorkspaceRef;
  tab: WorkspaceTabDescriptor;
  testId: string;
  entries: readonly WorkspaceTabMenuEntry[];
}

function FileTabMenuContent(props: TabMenuContentProps) {
  const { workspace, tab, testId } = props;
  const openWith = useFilePanelOpenWithMenu({ workspace, tabId: tab.tabId }, testId);
  return renderTabMenuContent({ ...props, openWith });
}

function renderTabMenuContent({
  workspace,
  tab,
  testId,
  entries,
  openWith,
}: TabMenuContentProps & { openWith?: ReturnType<typeof useFilePanelOpenWithMenu> }) {
  return (
    <ContextMenuContent
      align="start"
      minWidth={DROPDOWN_WIDTH}
      pages={openWith?.pages}
      testID={testId}
    >
      {entries.map((entry) => {
        if (entry.kind === "separator") return <ContextMenuSeparator key={entry.key} />;
        if (entry.kind === "file-actions") {
          return (
            <FileTabMenu key={entry.key} workspace={workspace} tab={tab} testIDBase={testId} />
          );
        }
        if (entry.kind === "file-panel-open-with") {
          return <Fragment key={entry.key}>{openWith?.trigger}</Fragment>;
        }
        return <TabContextMenuItem key={entry.key} entry={entry} />;
      })}
    </ContextMenuContent>
  );
}

function TabContextMenuItem({
  entry,
}: {
  entry: Extract<WorkspaceTabMenuEntry, { kind: "item" }>;
}) {
  const leading = useMemo(() => {
    switch (entry.icon) {
      case "message-square-plus":
        return <ThemedMessageSquarePlus size={16} uniProps={mutedColorMapping} />;
      case "copy":
        return <ThemedCopy size={16} uniProps={mutedColorMapping} />;
      case "rotate-cw":
        return <ThemedRotateCw size={16} uniProps={mutedColorMapping} />;
      case "arrow-left-to-line":
        return <ThemedArrowLeftToLine size={16} uniProps={mutedColorMapping} />;
      case "arrow-right-to-line":
        return <ThemedArrowRightToLine size={16} uniProps={mutedColorMapping} />;
      case "copy-x":
        return <ThemedCopyX size={16} uniProps={mutedColorMapping} />;
      case "panel-top-close":
        return <ThemedPanelTopClose size={16} uniProps={mutedColorMapping} />;
      case "pencil":
        return <ThemedPencil size={16} uniProps={mutedColorMapping} />;
      case "pin":
        return <ThemedPin size={16} uniProps={mutedColorMapping} />;
      case "pin-off":
        return <ThemedPinOff size={16} uniProps={mutedColorMapping} />;
      case "x":
        return <ThemedX size={16} uniProps={mutedColorMapping} />;
      default:
        return undefined;
    }
  }, [entry.icon]);
  const trailing = useMemo(
    () => (entry.hint ? <Text style={styles.menuItemHint}>{entry.hint}</Text> : undefined),
    [entry.hint],
  );
  return (
    <ContextMenuItem
      testID={entry.testID}
      disabled={entry.disabled}
      destructive={entry.destructive}
      onSelect={entry.onSelect}
      tooltip={entry.tooltip}
      leading={leading}
      trailing={trailing}
    >
      {entry.label}
    </ContextMenuItem>
  );
}

const styles = StyleSheet.create((theme) => ({
  menuItemHint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
