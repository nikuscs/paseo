import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { withUnistyles } from "react-native-unistyles";
import type { LucideIcon } from "lucide-react-native";
import type { CheckoutChangelist } from "@getpaseo/protocol/messages";
import ArrowRightToLine from "lucide-react-native/icons/arrow-right-to-line";
import Copy from "lucide-react-native/icons/copy";
import CopyPlus from "lucide-react-native/icons/copy-plus";
import Download from "lucide-react-native/icons/download";
import ExternalLink from "lucide-react-native/icons/external-link";
import FilePlus from "lucide-react-native/icons/file-plus";
import FileText from "lucide-react-native/icons/file-text";
import FolderMinus from "lucide-react-native/icons/folder-minus";
import FolderOpen from "lucide-react-native/icons/folder-open";
import FolderPlus from "lucide-react-native/icons/folder-plus";
import FolderTree from "lucide-react-native/icons/folder-tree";
import ListChecks from "lucide-react-native/icons/list-checks";
import ListX from "lucide-react-native/icons/list-x";
import MessageSquarePlus from "lucide-react-native/icons/message-square-plus";
import Pencil from "lucide-react-native/icons/pencil";
import Plus from "lucide-react-native/icons/plus";
import Trash2 from "lucide-react-native/icons/trash";
import Undo2 from "lucide-react-native/icons/undo-2";
import { useTranslation } from "react-i18next";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  useContextMenu,
} from "@/components/ui/context-menu";
import { MenuSubTrigger, MenuTextField, type MenuPageDefinition } from "@/components/ui/menu";
import type { ChangelistScope, FileChangelistMenuProps } from "@/git/changelists/scope";
import { ChangelistScopeSegmentPicker } from "@/git/changelists/scope-menu";

export type { FileChangelistMenuProps };

const foregroundMutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const destructiveColorMapping = (theme: Theme) => ({ color: theme.colors.destructive });

const ThemedListChecks = withUnistyles(ListChecks);
const ThemedListX = withUnistyles(ListX);
const ThemedPlus = withUnistyles(Plus);

type FileActionGroup = "create" | "open" | "reference" | "manage" | "destructive";

interface FileAction {
  key: string;
  group: FileActionGroup;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
  separatorBefore?: boolean;
  testID?: string;
}

function optionalFileAction(
  available: boolean,
  onSelect: (() => void) | undefined,
  action: Omit<FileAction, "onSelect">,
): FileAction | null {
  return available && onSelect ? { ...action, onSelect } : null;
}

function ChangelistInlineCreate({
  creating,
  onStartCreating,
  scope,
  onCreateAndAdd,
  testID,
}: {
  creating: boolean;
  onStartCreating: () => void;
  scope: ChangelistScope;
  onCreateAndAdd: (name: string, scope: ChangelistScope) => void;
  testID?: string;
}): ReactElement {
  const { t } = useTranslation();
  const menu = useContextMenu();
  const [name, setName] = useState("");
  const nameRef = useRef("");

  const handleChange = useCallback((value: string) => {
    nameRef.current = value;
    setName(value);
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmed = nameRef.current.trim();
    if (!trimmed) return;
    onCreateAndAdd(trimmed, scope);
    menu.setOpen(false);
  }, [menu, onCreateAndAdd, scope]);

  const leading = useMemo(
    () => <ThemedPlus size={ICON_SIZE.sm} uniProps={foregroundMutedColorMapping} />,
    [],
  );

  if (!creating) {
    return (
      <ContextMenuItem
        leading={leading}
        closeOnSelect={false}
        onSelect={onStartCreating}
        testID={testID}
      >
        {t("workspace.git.diff.changelists.newChangelist")}
      </ContextMenuItem>
    );
  }

  return (
    <>
      <MenuTextField
        initialValue=""
        onChangeText={handleChange}
        onSubmitEditing={handleSubmit}
        placeholder={t("workspace.git.diff.changelists.createPlaceholder")}
        autoFocus
        testID="changelist-menu-create-input"
      />
      <ContextMenuItem
        leading={leading}
        disabled={name.trim().length === 0}
        onSelect={handleSubmit}
        testID="changelist-menu-create-submit"
      >
        {t("workspace.git.diff.changelists.createAndAdd")}
      </ContextMenuItem>
    </>
  );
}

function ChangelistMenuOption({
  list,
  isCurrent,
  scope,
  onSelectList,
  testID,
}: {
  list: CheckoutChangelist;
  isCurrent: boolean;
  scope: ChangelistScope;
  onSelectList: (listId: string, scope: ChangelistScope) => void;
  testID?: string;
}): ReactElement {
  const leading = useMemo(
    () => <ThemedListChecks size={ICON_SIZE.sm} uniProps={foregroundMutedColorMapping} />,
    [],
  );

  const handleSelect = useCallback(() => {
    onSelectList(list.id, scope);
  }, [list.id, onSelectList, scope]);

  return (
    <ContextMenuItem leading={leading} selected={isCurrent} onSelect={handleSelect} testID={testID}>
      {list.name}
    </ContextMenuItem>
  );
}

interface FileActionsContextMenuContentProps {
  fileKind: "file" | "directory";
  fileExists?: boolean;
  onOpenFile?: () => void;
  onOpenInEditor?: () => void;
  editorTargetName?: string;
  onOpenToSide?: () => void;
  /** Only for a row listed outside the tree, such as a filter match. */
  onRevealInFiles?: () => void;
  onCopyPath?: () => void;
  onCopyRelativePath?: () => void;
  onReveal?: () => void;
  revealTargetName?: string;
  onDownload?: () => void;
  onAddToChat?: () => void;
  onNewFile?: () => void;
  onNewFolder?: () => void;
  onCollapseFolder?: () => void;
  onRename?: () => void;
  onDuplicate?: () => void;
  changelistMenu?: FileChangelistMenuProps;
  onRevert?: () => void;
  onDelete?: () => void;
  testIDPrefix?: string;
}

/**
 * Shared context-menu content for per-file actions. The file explorer tree and git diff pane
 * own their row triggers while sharing action availability, ordering, and chrome here.
 */
export function FileActionsContextMenuContent({
  fileKind,
  fileExists = true,
  onOpenFile,
  onOpenInEditor,
  editorTargetName,
  onOpenToSide,
  onRevealInFiles,
  onCopyPath,
  onCopyRelativePath,
  onReveal,
  revealTargetName,
  onDownload,
  onAddToChat,
  onNewFile,
  onNewFolder,
  onCollapseFolder,
  onRename,
  onDuplicate,
  changelistMenu,
  onRevert,
  onDelete,
  testIDPrefix,
}: FileActionsContextMenuContentProps): ReactElement | null {
  const { t } = useTranslation();
  const menu = useContextMenu();
  const [creatingChangelist, setCreatingChangelist] = useState(false);

  useEffect(() => {
    if (!menu.open) {
      setCreatingChangelist(false);
    }
  }, [menu.open]);

  const handleStartCreatingChangelist = useCallback(() => {
    setCreatingChangelist(true);
  }, []);
  const openInEditorAction = useMemo<FileAction | null>(
    () =>
      fileKind === "directory" && onOpenInEditor && editorTargetName
        ? {
            key: "open-in-editor",
            group: "open",
            label: t("workspace.fileActions.openIn", { target: editorTargetName }),
            icon: ExternalLink,
            onSelect: onOpenInEditor,
          }
        : null,
    [editorTargetName, fileKind, onOpenInEditor, t],
  );
  const actions = useMemo<FileAction[]>(() => {
    const availableFile = fileKind === "file" && fileExists;
    const specs: Array<FileAction | null> = [
      onNewFile
        ? {
            key: "new-file",
            group: "create",
            label: t("workspace.fileActions.newFile"),
            icon: FilePlus,
            onSelect: onNewFile,
          }
        : null,
      onNewFolder
        ? {
            key: "new-folder",
            group: "create",
            label: t("workspace.fileActions.newFolder"),
            icon: FolderPlus,
            onSelect: onNewFolder,
          }
        : null,
      onCollapseFolder
        ? {
            key: "collapse-folder",
            group: "open",
            label: t("workspace.fileActions.collapseFolder"),
            icon: FolderMinus,
            onSelect: onCollapseFolder,
          }
        : null,
      availableFile && onOpenFile
        ? {
            key: "open-file",
            group: "open",
            label: t("workspace.fileActions.openFile"),
            icon: FileText,
            onSelect: onOpenFile,
          }
        : null,
      openInEditorAction,
      optionalFileAction(availableFile, onOpenToSide, {
        key: "open-to-side",
        group: "open",
        label: t("workspace.fileActions.openToSide"),
        icon: ArrowRightToLine,
      }),
      optionalFileAction(true, onRevealInFiles, {
        key: "reveal-in-files",
        group: "open",
        label: t("workspace.fileActions.revealInFiles"),
        icon: FolderTree,
      }),
      onCopyPath
        ? {
            key: "copy-path",
            group: "reference",
            label: t("workspace.fileActions.copyPath"),
            icon: Copy,
            onSelect: onCopyPath,
          }
        : null,
      onCopyRelativePath
        ? {
            key: "copy-relative-path",
            group: "reference",
            label: t("workspace.fileActions.copyRelativePath"),
            icon: Copy,
            onSelect: onCopyRelativePath,
          }
        : null,
      onReveal && revealTargetName
        ? {
            key: "reveal",
            group: "reference",
            label: t("workspace.fileActions.revealIn", { target: revealTargetName }),
            icon: FolderOpen,
            onSelect: onReveal,
          }
        : null,
      availableFile && onDownload
        ? {
            key: "download",
            group: "reference",
            label: t("workspace.fileActions.download"),
            icon: Download,
            onSelect: onDownload,
          }
        : null,
      availableFile && onAddToChat
        ? {
            key: "add-to-chat",
            group: "reference",
            label: t("workspace.fileActions.addToChat"),
            icon: MessageSquarePlus,
            onSelect: onAddToChat,
          }
        : null,
      onRename
        ? {
            key: "rename",
            group: "manage",
            label: t("workspace.fileActions.rename"),
            icon: Pencil,
            onSelect: onRename,
          }
        : null,
      onDuplicate
        ? {
            key: "duplicate",
            group: "manage",
            label: t("workspace.fileActions.duplicate"),
            icon: CopyPlus,
            onSelect: onDuplicate,
          }
        : null,
      onRevert
        ? {
            key: "revert",
            group: "destructive",
            label: t("workspace.fileActions.revert"),
            icon: Undo2,
            onSelect: onRevert,
            destructive: true,
          }
        : null,
      onDelete
        ? {
            key: "delete",
            group: "destructive",
            label: t("workspace.fileActions.delete"),
            icon: Trash2,
            onSelect: onDelete,
            destructive: true,
          }
        : null,
    ];
    const availableActions = specs.filter((action): action is FileAction => action !== null);
    return availableActions.map((action, index) =>
      Object.assign(action, {
        separatorBefore: index > 0 && action.group !== availableActions[index - 1]?.group,
        testID: testIDPrefix ? `${testIDPrefix}-${action.key}` : undefined,
      }),
    );
  }, [
    fileExists,
    fileKind,
    onAddToChat,
    onCollapseFolder,
    onCopyPath,
    onCopyRelativePath,
    onDelete,
    onDownload,
    onDuplicate,
    onNewFile,
    onNewFolder,
    onOpenFile,
    openInEditorAction,
    onOpenToSide,
    onRename,
    onReveal,
    onRevealInFiles,
    onRevert,
    revealTargetName,
    t,
    testIDPrefix,
  ]);

  const changelistLeading = useMemo(
    () => <ThemedListChecks size={ICON_SIZE.sm} uniProps={foregroundMutedColorMapping} />,
    [],
  );
  const removeChangelistLeading = useMemo(
    () => <ThemedListX size={ICON_SIZE.sm} uniProps={foregroundMutedColorMapping} />,
    [],
  );
  const changelistPages = useMemo<MenuPageDefinition[] | undefined>(() => {
    if (!changelistMenu) return undefined;
    const { lists, currentListId, currentScope, onSelectList, onChangeScope, onCreateListAndAdd } =
      changelistMenu;
    const isExisting = Boolean(currentListId);
    const title = isExisting
      ? t("workspace.git.diff.changelists.moveToChangelist")
      : t("workspace.git.diff.changelists.addToChangelist");

    return [
      {
        id: "changelist",
        title,
        hoverIntent: !creatingChangelist,
        content: (
          <>
            <ChangelistScopeSegmentPicker
              currentScope={currentScope}
              onSelectScope={onChangeScope}
              testIDPrefix={testIDPrefix ? `${testIDPrefix}-changelist` : undefined}
            />
            <ContextMenuSeparator />
            {lists.map((list) => (
              <ChangelistMenuOption
                key={list.id}
                list={list}
                isCurrent={list.id === currentListId}
                scope={currentScope}
                onSelectList={onSelectList}
                testID={testIDPrefix ? `${testIDPrefix}-changelist-${list.id}` : undefined}
              />
            ))}
            {onCreateListAndAdd ? (
              <>
                <ContextMenuSeparator />
                <ChangelistInlineCreate
                  creating={creatingChangelist}
                  onStartCreating={handleStartCreatingChangelist}
                  scope={currentScope}
                  onCreateAndAdd={onCreateListAndAdd}
                  testID={testIDPrefix ? `${testIDPrefix}-changelist-new` : undefined}
                />
              </>
            ) : null}
          </>
        ),
      },
    ];
  }, [changelistMenu, creatingChangelist, handleStartCreatingChangelist, t, testIDPrefix]);

  if (actions.length === 0 && !changelistMenu) {
    return null;
  }

  const firstDestructiveIndex = actions.findIndex((action) => action.group === "destructive");
  const beforeDestructive =
    firstDestructiveIndex === -1 ? actions : actions.slice(0, firstDestructiveIndex);
  const destructiveActions =
    firstDestructiveIndex === -1 ? [] : actions.slice(firstDestructiveIndex);
  const needsSeparatorBeforeChangelist =
    beforeDestructive.length > 0 &&
    beforeDestructive[beforeDestructive.length - 1]?.group !== "manage";

  return (
    <ContextMenuContent
      align="start"
      width={220}
      pages={changelistPages}
      testID={testIDPrefix ? `${testIDPrefix}-context-menu` : undefined}
    >
      {beforeDestructive.map((action) => (
        <Fragment key={action.key}>
          {action.separatorBefore ? <ContextMenuSeparator /> : null}
          <FileActionMenuItem action={action} />
        </Fragment>
      ))}
      {changelistMenu ? (
        <>
          {needsSeparatorBeforeChangelist ? <ContextMenuSeparator /> : null}
          <MenuSubTrigger
            id="changelist"
            leading={changelistLeading}
            testID={testIDPrefix ? `${testIDPrefix}-changelist` : undefined}
          >
            {changelistMenu.currentListId
              ? t("workspace.git.diff.changelists.moveToChangelist")
              : t("workspace.git.diff.changelists.addToChangelist")}
          </MenuSubTrigger>
          {changelistMenu.currentListId && changelistMenu.onRemoveFromList ? (
            <ContextMenuItem
              leading={removeChangelistLeading}
              onSelect={changelistMenu.onRemoveFromList}
              testID={testIDPrefix ? `${testIDPrefix}-changelist-remove` : undefined}
            >
              {t("workspace.git.diff.changelists.removeFromChangelist")}
            </ContextMenuItem>
          ) : null}
        </>
      ) : null}
      {destructiveActions.map((action, index) => (
        <Fragment key={action.key}>
          {index === 0 && (beforeDestructive.length > 0 || changelistMenu) ? (
            <ContextMenuSeparator />
          ) : null}
          <FileActionMenuItem action={action} />
        </Fragment>
      ))}
    </ContextMenuContent>
  );
}

function FileActionMenuItem({ action }: { action: FileAction }): ReactElement {
  const leading = useMemo(() => {
    const ThemedIcon = withUnistyles(action.icon);
    return (
      <ThemedIcon
        size={ICON_SIZE.sm}
        uniProps={action.destructive ? destructiveColorMapping : foregroundMutedColorMapping}
      />
    );
  }, [action.destructive, action.icon]);
  return (
    <ContextMenuItem
      leading={leading}
      onSelect={action.onSelect}
      destructive={action.destructive}
      testID={action.testID}
    >
      {action.label}
    </ContextMenuItem>
  );
}
