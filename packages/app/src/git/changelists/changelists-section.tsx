import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type {
  CheckoutChangelist,
  CheckoutChangelistEntry,
  CheckoutChangelistsSnapshot,
} from "@getpaseo/protocol/messages";
import FileText from "lucide-react-native/icons/file-text";
import Filter from "lucide-react-native/icons/funnel";
import Folder from "lucide-react-native/icons/folder";
import MoreHorizontal from "lucide-react-native/icons/ellipsis";
import Pencil from "lucide-react-native/icons/pencil";
import Plus from "lucide-react-native/icons/plus";
import Trash2 from "lucide-react-native/icons/trash";
import X from "lucide-react-native/icons/x";
import { useTranslation } from "react-i18next";
import { useWorkspaceFileDragSource } from "@/attachments/use-workspace-file-drag-source";
import { DiffStat } from "@/components/diff-stat";
import {
  FileActionsContextMenuContent,
  type FileChangelistMenuProps,
} from "@/components/file-actions-menu";
import { hiddenSeparatorStyles, useSeparatorLines } from "@/components/separator-lines";
import { treeRowPaddingLeft } from "@/components/tree-primitives";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { bySizing } from "@/components/ui/control-geometry";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MenuLabel,
  MenuSubTrigger,
  MenuTextField,
  useMenuContext,
  type MenuPageDefinition,
  type MenuTriggerState,
} from "@/components/ui/menu";
import { PressHighlight } from "@/components/ui/press-highlight";
import { ScrollView } from "@/components/ui/scroll-view";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DiffFileHeader } from "@/git/diff-snapshot";
import { ThemedChevron, chevronColorMapping } from "@/git/themed-chevron";
import { useRevealsWithoutHover } from "@/hooks/hover-reveal";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { confirmDialog } from "@/utils/confirm-dialog";
import { findMatchingChangelistEntry, matchChangelistPattern } from "./match";
import { normalizeChangelistScope, type ChangelistScope } from "./scope";
import { ChangelistScopeSegmentPicker, getChangelistScopeLabel } from "./scope-menu";
import { useChangelistDropTarget } from "./use-changelist-drop-target";

const ThemedFileText = withUnistyles(FileText);
const ThemedFilter = withUnistyles(Filter);
const ThemedFolder = withUnistyles(Folder);
const ThemedMoreHorizontal = withUnistyles(MoreHorizontal);
const ThemedPencil = withUnistyles(Pencil);
const ThemedPlus = withUnistyles(Plus);
const ThemedTrash2 = withUnistyles(Trash2);
const ThemedX = withUnistyles(X);

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const destructiveColorMapping = (theme: Theme) => ({ color: theme.colors.destructive });

function fileRowTriggerStyle({ pressed }: MenuTriggerState) {
  return [styles.fileRow, pressed && styles.rowHover];
}

function fileRowFlatTriggerStyle({ pressed }: MenuTriggerState) {
  return [styles.fileRow, styles.fileRowFlat, pressed && styles.rowHover];
}

function iconButtonMenuStyle({ hovered, pressed, open }: MenuTriggerState) {
  return [styles.iconButton, (hovered || pressed || open) && styles.iconButtonHover];
}

function iconButtonPressStyle({
  hovered,
  pressed,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.iconButton, (Boolean(hovered) || pressed) && styles.iconButtonHover];
}

export interface ChangelistsSectionProps {
  serverId: string;
  workspaceId?: string | null;
  snapshot: CheckoutChangelistsSnapshot;
  defaultScope: ChangelistScope;
  onDefaultScopeChange: (scope: ChangelistScope) => void;
  hiddenByListId: Map<string, DiffFileHeader[]>;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  onSelectFile?: (path: string) => void;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  onCopyRelativePath?: (path: string) => void;
  onReveal?: (path: string) => void;
  revealTargetName?: string;
  onDownload?: (path: string) => void;
  onRevert?: (path: string, oldPath?: string) => void;
  onDropPathToList: (path: string, listId: string) => void;
  onChangePathScope: (
    path: string,
    scope: ChangelistScope,
    entry?: CheckoutChangelistEntry | null,
  ) => void;
  onRemovePath: (path: string, entry?: CheckoutChangelistEntry | null) => void;
  onCreateList: (name: string) => void;
  onRenameList: (listId: string, name: string) => void;
  onDeleteList: (listId: string, drop: boolean) => void;
  onCreateListAndAdd: (path: string, name: string) => void;
}

function ChangelistsHeaderMenuBody({
  defaultScope,
  onDefaultScopeChange,
  onCreate,
}: {
  defaultScope: ChangelistScope;
  onDefaultScopeChange: (scope: ChangelistScope) => void;
  onCreate: (name: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const menu = useMenuContext("ChangelistsHeaderMenuBody");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const nameRef = useRef("");

  useEffect(() => {
    if (!menu.open) {
      setCreating(false);
      setName("");
      nameRef.current = "";
    }
  }, [menu.open]);

  const handleStartCreating = useCallback(() => {
    setCreating(true);
  }, []);

  const handleChange = useCallback((value: string) => {
    nameRef.current = value;
    setName(value);
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmed = nameRef.current.trim();
    if (!trimmed) return;
    onCreate(trimmed);
    menu.setOpen(false);
  }, [menu, onCreate]);

  const leading = useMemo(
    () => <ThemedPlus size={ICON_SIZE.sm} uniProps={mutedColorMapping} />,
    [],
  );

  return (
    <>
      <MenuLabel>{t("workspace.git.diff.changelists.scopeDefaultLabel")}</MenuLabel>
      <ChangelistScopeSegmentPicker
        currentScope={defaultScope}
        onSelectScope={onDefaultScopeChange}
        testIDPrefix="changelists-default"
      />
      <DropdownMenuSeparator />
      {creating ? (
        <>
          <MenuTextField
            initialValue=""
            onChangeText={handleChange}
            onSubmitEditing={handleSubmit}
            placeholder={t("workspace.git.diff.changelists.createPlaceholder")}
            autoFocus
            testID="changelists-create-input"
          />
          <DropdownMenuItem
            leading={leading}
            disabled={name.trim().length === 0}
            onSelect={handleSubmit}
            testID="changelists-create-submit"
          >
            {t("workspace.git.diff.changelists.create")}
          </DropdownMenuItem>
        </>
      ) : (
        <DropdownMenuItem
          leading={leading}
          closeOnSelect={false}
          onSelect={handleStartCreating}
          testID="changelists-add-button"
        >
          {t("workspace.git.diff.changelists.newChangelist")}
        </DropdownMenuItem>
      )}
    </>
  );
}

function RenameChangelistPage({
  initialName,
  onRename,
}: {
  initialName: string;
  onRename: (name: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const menu = useMenuContext("RenameChangelistPage");
  const [name, setName] = useState(initialName);
  const nameRef = useRef(initialName);

  const handleChange = useCallback((value: string) => {
    nameRef.current = value;
    setName(value);
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmed = nameRef.current.trim();
    if (!trimmed) return;
    onRename(trimmed);
    menu.setOpen(false);
  }, [menu, onRename]);

  const leading = useMemo(
    () => <ThemedPencil size={ICON_SIZE.sm} uniProps={mutedColorMapping} />,
    [],
  );

  return (
    <>
      <MenuTextField
        initialValue={initialName}
        onChangeText={handleChange}
        onSubmitEditing={handleSubmit}
        placeholder={t("workspace.git.diff.changelists.renamePlaceholder")}
        autoFocus
        testID="changelist-rename-input"
      />
      <DropdownMenuSeparator />
      <DropdownMenuItem
        leading={leading}
        disabled={name.trim().length === 0}
        onSelect={handleSubmit}
        testID="changelist-rename-submit"
      >
        {t("workspace.git.diff.changelists.save")}
      </DropdownMenuItem>
    </>
  );
}

function describeChangelistRow(path: string, diffFile: DiffFileHeader | undefined) {
  const isGlobPattern = !diffFile && /[*?[]/.test(path);
  const isFolderPattern = !diffFile && !isGlobPattern && path.endsWith("/");
  const isVirtualEntry = isGlobPattern || isFolderPattern;
  const trimmed = isFolderPattern ? path.replace(/\/+$/, "") : path;
  const slashIdx = trimmed.lastIndexOf("/");
  const baseName = slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
  const dirName = slashIdx >= 0 ? trimmed.slice(0, slashIdx) : "";
  return {
    isGlobPattern,
    isFolderPattern,
    isVirtualEntry,
    displayName: isFolderPattern ? `${baseName}/` : baseName,
    dirName,
  };
}

function bindRowAction<T extends () => void>(
  enabled: boolean,
  source: unknown,
  callback: T,
): T | undefined {
  return enabled && source ? callback : undefined;
}

function ChangelistRowRemoveButton({
  visible,
  onPress,
  testID,
}: {
  visible: boolean;
  onPress: () => void;
  testID: string;
}): ReactElement {
  const { t } = useTranslation();
  const label = t("workspace.git.diff.changelists.removeFromChangelist");
  return (
    <View
      style={[styles.removeButtonSlot, !visible && styles.removeButtonHidden]}
      pointerEvents={visible ? "auto" : "none"}
    >
      <Tooltip delayDuration={300} enabledOnDesktop enabledOnMobile={false}>
        <TooltipTrigger asChild>
          <PressHighlight
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            style={iconButtonPressStyle}
            testID={testID}
          >
            <ThemedX size={12} uniProps={mutedColorMapping} />
          </PressHighlight>
        </TooltipTrigger>
        <TooltipContent side="left" align="center" offset={6}>
          <Text style={styles.tooltipText}>{label}</Text>
        </TooltipContent>
      </Tooltip>
    </View>
  );
}

function ChangelistRowIcon({
  isGlobPattern,
  isFolderPattern,
}: {
  isGlobPattern: boolean;
  isFolderPattern: boolean;
}): ReactElement {
  if (isGlobPattern) {
    return <ThemedFilter size={13} uniProps={mutedColorMapping} />;
  }
  if (isFolderPattern) {
    return <ThemedFolder size={13} uniProps={mutedColorMapping} />;
  }
  return <ThemedFileText size={13} uniProps={mutedColorMapping} />;
}

function ChangelistFileRow({
  path,
  oldPath,
  diffFile,
  entry,
  entryScope,
  indented,
  listId,
  lists,
  serverId,
  workspaceId,
  onSelectFile,
  onOpenFile,
  onOpenToSide,
  onAddToChat,
  onCopyPath,
  onCopyRelativePath,
  onReveal,
  revealTargetName,
  onDownload,
  onRevert,
  onMoveToList,
  onChangeScope,
  onRemoveFromList,
  onCreateListAndAdd,
}: {
  path: string;
  oldPath?: string;
  diffFile?: DiffFileHeader;
  entry: CheckoutChangelistEntry | null;
  entryScope: ChangelistScope;
  indented: boolean;
  listId: string;
  lists: readonly CheckoutChangelist[];
  serverId: string;
  workspaceId?: string | null;
  onSelectFile?: (path: string) => void;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  onCopyRelativePath?: (path: string) => void;
  onReveal?: (path: string) => void;
  revealTargetName?: string;
  onDownload?: (path: string) => void;
  onRevert?: (path: string, oldPath?: string) => void;
  onMoveToList: (path: string, targetListId: string) => void;
  onChangeScope: (
    path: string,
    scope: ChangelistScope,
    entry?: CheckoutChangelistEntry | null,
  ) => void;
  onRemoveFromList: (path: string, entry?: CheckoutChangelistEntry | null) => void;
  onCreateListAndAdd: (path: string, name: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const revealsWithoutHover = useRevealsWithoutHover();
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setIsHovered(true), []);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);
  const handleRemove = useCallback(
    () => onRemoveFromList(path, entry),
    [entry, onRemoveFromList, path],
  );
  const showRemove = isHovered || revealsWithoutHover;
  const row = describeChangelistRow(path, diffFile);
  const canDrag = Boolean(workspaceId) && !row.isVirtualEntry;
  const dragSourceRef = useWorkspaceFileDragSource({
    enabled: canDrag,
    disabled: diffFile?.isDeleted === true || row.isVirtualEntry,
    serverId,
    workspaceId: workspaceId ?? null,
    path,
  });

  const handlePress = useCallback(() => {
    if (row.isVirtualEntry) return;
    const handler = diffFile && onSelectFile ? onSelectFile : onOpenFile;
    handler?.(path);
  }, [diffFile, onOpenFile, onSelectFile, path, row.isVirtualEntry]);

  const changelistMenu = useMemo<FileChangelistMenuProps>(
    () => ({
      lists,
      currentListId: listId,
      currentScope: entryScope,
      onSelectList: (targetListId) => onMoveToList(path, targetListId),
      onChangeScope: (scope) => onChangeScope(path, scope, entry),
      onRemoveFromList: () => onRemoveFromList(path, entry),
      onCreateListAndAdd: (name) => onCreateListAndAdd(path, name),
    }),
    [
      entry,
      entryScope,
      listId,
      lists,
      onChangeScope,
      onCreateListAndAdd,
      onMoveToList,
      onRemoveFromList,
      path,
    ],
  );

  const openFile = useCallback(() => onOpenFile?.(path), [onOpenFile, path]);
  const openToSide = useCallback(() => onOpenToSide?.(path), [onOpenToSide, path]);
  const addToChat = useCallback(() => onAddToChat?.(path), [onAddToChat, path]);
  const copyPath = useCallback(() => onCopyPath?.(path), [onCopyPath, path]);
  const copyRelativePath = useCallback(
    () => onCopyRelativePath?.(path),
    [onCopyRelativePath, path],
  );
  const reveal = useCallback(() => onReveal?.(path), [onReveal, path]);
  const download = useCallback(() => onDownload?.(path), [onDownload, path]);
  const revert = useCallback(() => onRevert?.(path, oldPath), [oldPath, onRevert, path]);

  const canFileAct = !row.isVirtualEntry;
  const canPathAct = !row.isGlobPattern;

  return (
    <View
      style={[styles.fileRowOuter, isHovered && styles.rowHover]}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <ContextMenu>
        <ContextMenuTrigger
          onPress={handlePress}
          style={indented ? fileRowTriggerStyle : fileRowFlatTriggerStyle}
          testID={`changelist-file-${listId}-${path}`}
        >
          <View ref={dragSourceRef} style={styles.fileRowInner}>
            <ChangelistRowIcon
              isGlobPattern={row.isGlobPattern}
              isFolderPattern={row.isFolderPattern}
            />
            <Text style={[styles.fileName, !diffFile && styles.fileNameClean]} numberOfLines={1}>
              {row.displayName}
            </Text>
            {row.dirName ? (
              <Text style={styles.fileDir} numberOfLines={1} ellipsizeMode="head">
                {row.dirName}
              </Text>
            ) : null}
            {diffFile ? (
              <View style={styles.fileTrailing}>
                {entryScope !== "branch" ? (
                  <Text style={styles.scopeBadge} numberOfLines={1}>
                    {getChangelistScopeLabel(t, entryScope)}
                  </Text>
                ) : null}
                <DiffStat additions={diffFile.additions} deletions={diffFile.deletions} />
              </View>
            ) : (
              <Text style={styles.cleanTag} numberOfLines={1}>
                {getChangelistScopeLabel(t, entryScope)}
              </Text>
            )}
          </View>
        </ContextMenuTrigger>
        <FileActionsContextMenuContent
          fileKind={row.isFolderPattern ? "directory" : "file"}
          fileExists={canFileAct && diffFile?.isDeleted !== true}
          onOpenFile={bindRowAction(canFileAct, onOpenFile, openFile)}
          onOpenToSide={bindRowAction(canFileAct, onOpenToSide, openToSide)}
          onAddToChat={bindRowAction(canFileAct, onAddToChat, addToChat)}
          onCopyPath={bindRowAction(canPathAct, onCopyPath, copyPath)}
          onCopyRelativePath={bindRowAction(true, onCopyRelativePath, copyRelativePath)}
          onReveal={bindRowAction(canPathAct, onReveal, reveal)}
          revealTargetName={revealTargetName}
          onDownload={bindRowAction(canFileAct, onDownload, download)}
          changelistMenu={changelistMenu}
          onRevert={bindRowAction(canFileAct && Boolean(diffFile), onRevert, revert)}
          testIDPrefix={`changelist-file-${listId}`}
        />
      </ContextMenu>
      <ChangelistRowRemoveButton
        visible={showRemove}
        onPress={handleRemove}
        testID={`changelist-file-remove-${listId}-${path}`}
      />
    </View>
  );
}

function ChangelistGroupBody({
  listId,
  allLists,
  indented,
  changedFiles,
  entries,
  cleanEntries,
  serverId,
  workspaceId,
  onSelectFile,
  onOpenFile,
  onOpenToSide,
  onAddToChat,
  onCopyPath,
  onCopyRelativePath,
  onReveal,
  revealTargetName,
  onDownload,
  onRevert,
  onDropPathToList,
  onChangePathScope,
  onRemovePath,
  onCreateListAndAdd,
}: {
  listId: string;
  allLists: readonly CheckoutChangelist[];
  indented: boolean;
  changedFiles: readonly DiffFileHeader[];
  entries: readonly CheckoutChangelistEntry[];
  cleanEntries: readonly CheckoutChangelistEntry[];
  serverId: string;
  workspaceId?: string | null;
  onSelectFile?: (path: string) => void;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  onCopyRelativePath?: (path: string) => void;
  onReveal?: (path: string) => void;
  revealTargetName?: string;
  onDownload?: (path: string) => void;
  onRevert?: (path: string, oldPath?: string) => void;
  onDropPathToList: (path: string, listId: string) => void;
  onChangePathScope: (
    path: string,
    scope: ChangelistScope,
    entry?: CheckoutChangelistEntry | null,
  ) => void;
  onRemovePath: (path: string, entry?: CheckoutChangelistEntry | null) => void;
  onCreateListAndAdd: (path: string, name: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const revealsWithoutHover = useRevealsWithoutHover();
  if (changedFiles.length === 0 && cleanEntries.length === 0) {
    return (
      <Text style={indented ? styles.emptyGroupText : styles.emptyGroupTextFlat}>
        {revealsWithoutHover
          ? t("workspace.git.diff.changelists.emptyListTouch")
          : t("workspace.git.diff.changelists.emptyList")}
      </Text>
    );
  }
  return (
    <View style={styles.groupBody}>
      {changedFiles.map((file) => {
        const matched = findMatchingChangelistEntry(file.path, entries);
        return (
          <ChangelistFileRow
            key={`diff:${file.path}`}
            path={file.path}
            oldPath={file.oldPath}
            diffFile={file}
            entry={matched}
            entryScope={normalizeChangelistScope(matched?.scopeKind)}
            indented={indented}
            listId={listId}
            lists={allLists}
            serverId={serverId}
            workspaceId={workspaceId}
            onSelectFile={onSelectFile}
            onOpenFile={onOpenFile}
            onOpenToSide={onOpenToSide}
            onAddToChat={onAddToChat}
            onCopyPath={onCopyPath}
            onCopyRelativePath={onCopyRelativePath}
            onReveal={onReveal}
            revealTargetName={revealTargetName}
            onDownload={onDownload}
            onRevert={onRevert}
            onMoveToList={onDropPathToList}
            onChangeScope={onChangePathScope}
            onRemoveFromList={onRemovePath}
            onCreateListAndAdd={onCreateListAndAdd}
          />
        );
      })}
      {cleanEntries.map((entry) => (
        <ChangelistFileRow
          key={`clean:${entry.scopeKind}:${entry.scopeKey}:${entry.pattern}`}
          path={entry.pattern}
          entry={entry}
          entryScope={normalizeChangelistScope(entry.scopeKind)}
          indented={indented}
          listId={listId}
          lists={allLists}
          serverId={serverId}
          workspaceId={workspaceId}
          onOpenFile={onOpenFile}
          onOpenToSide={onOpenToSide}
          onAddToChat={onAddToChat}
          onCopyPath={onCopyPath}
          onCopyRelativePath={onCopyRelativePath}
          onReveal={onReveal}
          revealTargetName={revealTargetName}
          onDownload={onDownload}
          onMoveToList={onDropPathToList}
          onChangeScope={onChangePathScope}
          onRemoveFromList={onRemovePath}
          onCreateListAndAdd={onCreateListAndAdd}
        />
      ))}
    </View>
  );
}

function ChangelistGroup({
  list,
  allLists,
  showDivider,
  changedFiles,
  entries,
  serverId,
  workspaceId,
  onSelectFile,
  onOpenFile,
  onOpenToSide,
  onAddToChat,
  onCopyPath,
  onCopyRelativePath,
  onReveal,
  revealTargetName,
  onDownload,
  onRevert,
  onDropPathToList,
  onChangePathScope,
  onRemovePath,
  onRenameList,
  onDeleteList,
  onCreateListAndAdd,
}: {
  list: CheckoutChangelist;
  allLists: readonly CheckoutChangelist[];
  showDivider: boolean;
  changedFiles: readonly DiffFileHeader[];
  entries: readonly CheckoutChangelistEntry[];
  serverId: string;
  workspaceId?: string | null;
  onSelectFile?: (path: string) => void;
  onOpenFile?: (path: string) => void;
  onOpenToSide?: (path: string) => void;
  onAddToChat?: (path: string) => void;
  onCopyPath?: (path: string) => void;
  onCopyRelativePath?: (path: string) => void;
  onReveal?: (path: string) => void;
  revealTargetName?: string;
  onDownload?: (path: string) => void;
  onRevert?: (path: string, oldPath?: string) => void;
  onDropPathToList: (path: string, listId: string) => void;
  onChangePathScope: (
    path: string,
    scope: ChangelistScope,
    entry?: CheckoutChangelistEntry | null,
  ) => void;
  onRemovePath: (path: string, entry?: CheckoutChangelistEntry | null) => void;
  onRenameList: (listId: string, name: string) => void;
  onDeleteList: (listId: string, drop: boolean) => void;
  onCreateListAndAdd: (path: string, name: string) => void;
}): ReactElement {
  const { t } = useTranslation();

  const handleDrop = useCallback(
    (path: string) => {
      onDropPathToList(path, list.id);
    },
    [list.id, onDropPathToList],
  );

  const { dropRef, isDragOver } = useChangelistDropTarget({
    enabled: Boolean(workspaceId),
    serverId,
    workspaceId,
    onDropPath: handleDrop,
  });

  const cleanEntries = useMemo(
    () =>
      entries.filter(
        (entry) => !changedFiles.some((file) => matchChangelistPattern(file.path, entry.pattern)),
      ),
    [changedFiles, entries],
  );

  const handleRenameSubmit = useCallback(
    (newName: string) => {
      onRenameList(list.id, newName);
    },
    [list.id, onRenameList],
  );

  const handleDeleteKeep = useCallback(() => {
    onDeleteList(list.id, false);
  }, [list.id, onDeleteList]);

  const handleDeleteDrop = useCallback(() => {
    void (async () => {
      const confirmed = await confirmDialog({
        title: t("workspace.git.diff.changelists.confirmDeleteDropTitle"),
        message: t("workspace.git.diff.changelists.confirmDeleteDropMessage", {
          name: list.name,
        }),
        confirmLabel: t("workspace.git.diff.changelists.confirmDeleteConfirm"),
        cancelLabel: t("workspace.git.diff.changelists.confirmDeleteCancel"),
        destructive: true,
      });
      if (confirmed) {
        onDeleteList(list.id, true);
      }
    })();
  }, [list.id, list.name, onDeleteList, t]);

  const renameIcon = useMemo(
    () => <ThemedPencil size={ICON_SIZE.sm} uniProps={mutedColorMapping} />,
    [],
  );
  const deleteIcon = useMemo(
    () => <ThemedTrash2 size={ICON_SIZE.sm} uniProps={destructiveColorMapping} />,
    [],
  );

  const menuPages = useMemo<MenuPageDefinition[]>(
    () => [
      {
        id: "rename",
        title: t("workspace.git.diff.changelists.rename"),
        hoverIntent: false,
        content: <RenameChangelistPage initialName={list.name} onRename={handleRenameSubmit} />,
      },
    ],
    [handleRenameSubmit, list.name, t],
  );

  const isDefault = list.id === "default";
  const showGroupHeader = !(isDefault && allLists.length === 1);
  let groupCountText = "0";
  if (changedFiles.length > 0) {
    groupCountText = `${changedFiles.length}`;
  } else if (cleanEntries.length > 0) {
    groupCountText = `${cleanEntries.length}`;
  }

  return (
    <View
      ref={dropRef}
      style={[
        styles.group,
        showDivider && styles.groupDivider,
        isDragOver && styles.groupDropActive,
      ]}
      testID={`changelist-group-${list.id}`}
    >
      {showGroupHeader ? (
        <View style={styles.groupHeaderRow}>
          <Text style={styles.groupName} numberOfLines={1}>
            {list.name}
          </Text>
          <Text style={styles.groupCount}>{groupCountText}</Text>

          {isDefault ? null : (
            <DropdownMenu compactMode="sheet">
              <DropdownMenuTrigger
                accessibilityRole="button"
                accessibilityLabel={list.name}
                style={iconButtonMenuStyle}
                testID={`changelist-actions-${list.id}`}
              >
                <ThemedMoreHorizontal size={13} uniProps={mutedColorMapping} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" width={220} pages={menuPages}>
                <MenuSubTrigger id="rename" leading={renameIcon}>
                  {t("workspace.git.diff.changelists.rename")}
                </MenuSubTrigger>
                <DropdownMenuSeparator />
                <DropdownMenuItem leading={deleteIcon} destructive onSelect={handleDeleteKeep}>
                  {t("workspace.git.diff.changelists.deleteMoveToDefault")}
                </DropdownMenuItem>
                <DropdownMenuItem leading={deleteIcon} destructive onSelect={handleDeleteDrop}>
                  {t("workspace.git.diff.changelists.deleteAndUnexclude")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </View>
      ) : null}

      <ChangelistGroupBody
        listId={list.id}
        allLists={allLists}
        indented={showGroupHeader}
        changedFiles={changedFiles}
        entries={entries}
        cleanEntries={cleanEntries}
        serverId={serverId}
        workspaceId={workspaceId}
        onSelectFile={onSelectFile}
        onOpenFile={onOpenFile}
        onOpenToSide={onOpenToSide}
        onAddToChat={onAddToChat}
        onCopyPath={onCopyPath}
        onCopyRelativePath={onCopyRelativePath}
        onReveal={onReveal}
        revealTargetName={revealTargetName}
        onDownload={onDownload}
        onRevert={onRevert}
        onDropPathToList={onDropPathToList}
        onChangePathScope={onChangePathScope}
        onRemovePath={onRemovePath}
        onCreateListAndAdd={onCreateListAndAdd}
      />
    </View>
  );
}

export function ChangelistsSection({
  serverId,
  workspaceId,
  snapshot,
  defaultScope,
  onDefaultScopeChange,
  hiddenByListId,
  collapsed = true,
  onCollapsedChange,
  onSelectFile,
  onOpenFile,
  onOpenToSide,
  onAddToChat,
  onCopyPath,
  onCopyRelativePath,
  onReveal,
  revealTargetName,
  onDownload,
  onRevert,
  onDropPathToList,
  onChangePathScope,
  onRemovePath,
  onCreateList,
  onRenameList,
  onDeleteList,
  onCreateListAndAdd,
}: ChangelistsSectionProps): ReactElement {
  const { t } = useTranslation();
  const separatorLines = useSeparatorLines();

  const handleToggleSection = useCallback(() => {
    onCollapsedChange?.(!collapsed);
  }, [collapsed, onCollapsedChange]);

  const handleDropOnHeader = useCallback(
    (path: string) => {
      onDropPathToList(path, "default");
      if (collapsed) {
        onCollapsedChange?.(false);
      }
    },
    [collapsed, onCollapsedChange, onDropPathToList],
  );

  const { dropRef: headerDropRef, isDragOver: isHeaderDragOver } = useChangelistDropTarget({
    enabled: Boolean(workspaceId),
    serverId,
    workspaceId,
    onDropPath: handleDropOnHeader,
  });

  const entriesByListId = useMemo(() => {
    const map = new Map<string, CheckoutChangelistEntry[]>();
    for (const entry of snapshot.entries) {
      const bucket = map.get(entry.list) ?? [];
      bucket.push(entry);
      map.set(entry.list, bucket);
    }
    return map;
  }, [snapshot.entries]);

  const headerChevronStyle = useMemo(
    () => [styles.headerChevron, !collapsed && styles.headerChevronExpanded],
    [collapsed],
  );
  const containerStyle = useMemo(
    () => [styles.container, !separatorLines && hiddenSeparatorStyles.top],
    [separatorLines],
  );

  return (
    <View style={containerStyle} testID="changelists-section">
      <View
        ref={headerDropRef}
        style={[styles.headerRow, isHeaderDragOver && styles.headerDropActive]}
      >
        <PressHighlight
          accessibilityRole="button"
          testID="changelists-section-header"
          onPress={handleToggleSection}
          style={styles.headerMain}
        >
          <View style={headerChevronStyle}>
            <ThemedChevron size={14} uniProps={chevronColorMapping} />
          </View>
          <Text style={styles.title}>{t("workspace.git.diff.changelists.title")}</Text>
        </PressHighlight>

        <DropdownMenu compactMode="sheet">
          <DropdownMenuTrigger
            accessibilityRole="button"
            accessibilityLabel={t("workspace.git.diff.changelists.title")}
            style={iconButtonMenuStyle}
            testID="changelists-more-button"
          >
            <ThemedMoreHorizontal size={14} uniProps={mutedColorMapping} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            width={284}
            sheetTitle={t("workspace.git.diff.changelists.title")}
          >
            <ChangelistsHeaderMenuBody
              defaultScope={defaultScope}
              onDefaultScopeChange={onDefaultScopeChange}
              onCreate={onCreateList}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </View>

      {collapsed ? null : (
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.list}>
          {snapshot.lists.map((list, index) => (
            <ChangelistGroup
              key={list.id}
              list={list}
              allLists={snapshot.lists}
              showDivider={index > 0 && separatorLines}
              changedFiles={hiddenByListId.get(list.id) ?? []}
              entries={entriesByListId.get(list.id) ?? []}
              serverId={serverId}
              workspaceId={workspaceId}
              onSelectFile={onSelectFile}
              onOpenFile={onOpenFile}
              onOpenToSide={onOpenToSide}
              onAddToChat={onAddToChat}
              onCopyPath={onCopyPath}
              onCopyRelativePath={onCopyRelativePath}
              onReveal={onReveal}
              revealTargetName={revealTargetName}
              onDownload={onDownload}
              onRevert={onRevert}
              onDropPathToList={onDropPathToList}
              onChangePathScope={onChangePathScope}
              onRemovePath={onRemovePath}
              onRenameList={onRenameList}
              onDeleteList={onDeleteList}
              onCreateListAndAdd={onCreateListAndAdd}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    maxHeight: "42%",
    flexShrink: 1,
    minHeight: 0,
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: treeRowPaddingLeft(0),
    paddingRight: theme.spacing[2],
    gap: theme.spacing[2],
    flexShrink: 0,
  },
  headerDropActive: {
    backgroundColor: theme.colors.statusWarningTint,
  },
  headerMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[2],
    minWidth: 0,
  },
  headerChevron: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  headerChevronExpanded: {
    transform: [{ rotate: "90deg" }],
  },
  title: {
    fontSize: theme.fontSize.base,
    color: theme.colors.foreground,
  },
  scrollView: {
    flexGrow: 0,
  },
  list: {
    paddingBottom: theme.spacing[2],
    gap: 2,
  },
  group: {
    borderTopWidth: 0,
  },
  groupDivider: {
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
    marginTop: theme.spacing[1],
    paddingTop: theme.spacing[1],
  },
  groupDropActive: {
    backgroundColor: theme.colors.statusWarningTint,
  },
  groupHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: treeRowPaddingLeft(0),
    paddingRight: theme.spacing[3],
    minHeight: bySizing({ touch: 32, pointer: 24 }),
    gap: 6,
  },
  groupName: {
    fontSize: 12,
    fontWeight: "500",
    color: theme.colors.foreground,
    flexShrink: 1,
  },
  groupCount: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
    color: theme.colors.foregroundMuted,
    marginLeft: "auto",
  },
  iconButton: {
    width: bySizing({ touch: 32, pointer: 22 }),
    height: bySizing({ touch: 32, pointer: 22 }),
    borderRadius: theme.borderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  iconButtonHover: {
    backgroundColor: theme.colors.surface2,
  },
  fileTrailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginLeft: "auto",
  },
  scopeBadge: {
    fontSize: 10,
    color: theme.colors.foregroundMuted,
  },
  groupBody: {
    paddingBottom: 2,
  },
  fileRowOuter: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    minHeight: bySizing({ touch: 38, pointer: 26 }),
  },
  fileRow: {
    flex: 1,
    minWidth: 0,
    paddingLeft: treeRowPaddingLeft(1),
    paddingRight: theme.spacing[1],
    minHeight: bySizing({ touch: 38, pointer: 26 }),
    justifyContent: "center",
  },
  fileRowFlat: {
    paddingLeft: treeRowPaddingLeft(0),
  },
  removeButtonSlot: {
    paddingRight: theme.spacing[2],
    flexShrink: 0,
  },
  removeButtonHidden: {
    opacity: 0,
  },
  tooltipText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.popoverForeground,
  },
  rowHover: {
    backgroundColor: theme.colors.surface1,
  },
  fileRowInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
  },
  fileName: {
    fontSize: 12,
    color: theme.colors.foreground,
    flexShrink: 1,
  },
  fileNameClean: {
    color: theme.colors.foregroundMuted,
  },
  fileDir: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    flex: 1,
    minWidth: 0,
  },
  cleanTag: {
    fontSize: 10,
    color: theme.colors.foregroundMuted,
    marginLeft: "auto",
  },
  emptyGroupText: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    paddingLeft: treeRowPaddingLeft(1),
    paddingRight: theme.spacing[3],
    paddingVertical: 4,
  },
  emptyGroupTextFlat: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    paddingLeft: treeRowPaddingLeft(0),
    paddingRight: theme.spacing[3],
    paddingVertical: 4,
  },
}));
