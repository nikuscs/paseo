import { useTranslation } from "react-i18next";
import { ActionUndoToast } from "@/components/ui/action-undo-toast";

export function WorkspaceArchivedToast({
  count = 1,
  message: customMessage,
  onUndo,
  showUndoShortcut = true,
}: {
  count?: number;
  message?: string;
  onUndo: () => void;
  /** The badge names the workspace-archive undo shortcut; other undos leave it off. */
  showUndoShortcut?: boolean;
}) {
  const { t } = useTranslation();
  const message =
    customMessage ??
    (count === 1
      ? t("sidebar.workspace.toasts.archived")
      : t("sidebar.workspace.toasts.archivedCount", { count }));

  return (
    <ActionUndoToast
      message={message}
      undoLabel={t("sidebar.workspace.toasts.undoArchive")}
      shortcutActionId={showUndoShortcut ? "paseo/workspace.archive.undo" : null}
      undoTestID="workspace-archived-toast-undo"
      onUndo={onUndo}
    />
  );
}
