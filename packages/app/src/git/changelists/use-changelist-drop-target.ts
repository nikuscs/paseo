import type { RefCallback } from "react";
import type { View } from "react-native";

export interface ChangelistDropTargetInput {
  enabled: boolean;
  serverId: string;
  workspaceId: string | null | undefined;
  onDropPath: (path: string) => void;
}

export interface ChangelistDropTargetResult {
  dropRef: RefCallback<View>;
  isDragOver: boolean;
}

const noopRef: RefCallback<View> = () => {};

export function useChangelistDropTarget(
  _input: ChangelistDropTargetInput,
): ChangelistDropTargetResult {
  return { dropRef: noopRef, isDragOver: false };
}
