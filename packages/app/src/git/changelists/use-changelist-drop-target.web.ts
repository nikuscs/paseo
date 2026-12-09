import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "react-native";
import {
  parseWorkspaceFileDragPayload,
  resolveWorkspaceFileDrop,
  WORKSPACE_FILE_DRAG_MIME,
} from "@/attachments/workspace-file-drag";
import type {
  ChangelistDropTargetInput,
  ChangelistDropTargetResult,
} from "./use-changelist-drop-target";

export function useChangelistDropTarget({
  enabled,
  serverId,
  workspaceId,
  onDropPath,
}: ChangelistDropTargetInput): ChangelistDropTargetResult {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const onDropPathRef = useRef(onDropPath);
  onDropPathRef.current = onDropPath;

  const dropRef = useCallback((node: View | null) => {
    setElement(node as unknown as HTMLElement | null);
  }, []);

  useEffect(() => {
    if (!element || !enabled || !workspaceId) {
      setIsDragOver(false);
      return;
    }

    let depth = 0;

    function hasWorkspaceFileDrag(event: DragEvent): boolean {
      const types = event.dataTransfer?.types;
      if (!types) return false;
      return Array.from(types).includes(WORKSPACE_FILE_DRAG_MIME);
    }

    function handleDragEnter(event: DragEvent) {
      if (!hasWorkspaceFileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      depth += 1;
      setIsDragOver(true);
    }

    function handleDragOver(event: DragEvent) {
      if (!hasWorkspaceFileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
      setIsDragOver(true);
    }

    function handleDragLeave(event: DragEvent) {
      if (!hasWorkspaceFileDrag(event)) return;
      event.stopPropagation();
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        setIsDragOver(false);
      }
    }

    function handleDrop(event: DragEvent) {
      if (!hasWorkspaceFileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      depth = 0;
      setIsDragOver(false);
      const raw = event.dataTransfer?.getData(WORKSPACE_FILE_DRAG_MIME);
      if (!raw || !workspaceId) return;
      const payload = parseWorkspaceFileDragPayload(raw);
      if (!payload) return;
      const attachment = resolveWorkspaceFileDrop({
        payload,
        serverId,
        workspaceId,
      });
      if (attachment?.path) {
        onDropPathRef.current(attachment.path);
      }
    }

    element.addEventListener("dragenter", handleDragEnter);
    element.addEventListener("dragover", handleDragOver);
    element.addEventListener("dragleave", handleDragLeave);
    element.addEventListener("drop", handleDrop);
    return () => {
      element.removeEventListener("dragenter", handleDragEnter);
      element.removeEventListener("dragover", handleDragOver);
      element.removeEventListener("dragleave", handleDragLeave);
      element.removeEventListener("drop", handleDrop);
    };
  }, [element, enabled, serverId, workspaceId]);

  return { dropRef, isDragOver };
}
