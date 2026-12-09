import { create } from "zustand";
import type { CheckoutChangelist } from "@getpaseo/protocol/messages";

export type ChangelistScope = "branch" | "repo" | "local" | "global";

export const CHANGELIST_SCOPES: readonly ChangelistScope[] = ["branch", "repo", "local", "global"];

export function normalizeChangelistScope(value: string | null | undefined): ChangelistScope {
  if (value === "branch" || value === "repo" || value === "local" || value === "global") {
    return value;
  }
  return "branch";
}

function scopeStoreKey(serverId: string, cwd: string): string {
  return `${serverId}::${cwd}`;
}

interface ChangelistScopeStore {
  byCheckout: Record<string, ChangelistScope>;
  setScope: (serverId: string, cwd: string, scope: ChangelistScope) => void;
}

export const useChangelistScopeStore = create<ChangelistScopeStore>((set) => ({
  byCheckout: {},
  setScope: (serverId, cwd, scope) =>
    set((state) => {
      const key = scopeStoreKey(serverId, cwd);
      if (state.byCheckout[key] === scope) return state;
      return { byCheckout: { ...state.byCheckout, [key]: scope } };
    }),
}));

export function selectCheckoutChangelistScope(
  serverId: string,
  cwd: string,
): (state: ChangelistScopeStore) => ChangelistScope {
  const key = scopeStoreKey(serverId, cwd);
  return (state) => state.byCheckout[key] ?? "branch";
}

export interface FileChangelistMenuProps {
  lists: readonly CheckoutChangelist[];
  currentListId?: string | null;
  currentScope: ChangelistScope;
  onSelectList: (listId: string, scope: ChangelistScope) => void;
  onChangeScope: (scope: ChangelistScope) => void;
  onRemoveFromList?: () => void;
  onCreateListAndAdd?: (name: string, scope: ChangelistScope) => void;
}

export interface ChangelistMenuController {
  lists: readonly CheckoutChangelist[];
  defaultScope: ChangelistScope;
  getCurrentListId: (path: string) => string | null;
  getCurrentScope: (path: string) => ChangelistScope;
  onAddToList: (path: string, listId: string, scope?: ChangelistScope) => void;
  onChangeScope: (path: string, scope: ChangelistScope) => void;
  onRemoveFromList: (path: string) => void;
  onCreateListAndAdd: (path: string, name: string, scope?: ChangelistScope) => void;
}

export function buildFileChangelistMenuProps(
  controller: ChangelistMenuController | undefined,
  path: string,
): FileChangelistMenuProps | undefined {
  if (!controller) return undefined;
  const currentListId = controller.getCurrentListId(path);
  return {
    lists: controller.lists,
    currentListId,
    currentScope: controller.getCurrentScope(path),
    onSelectList: (listId, scope) => controller.onAddToList(path, listId, scope),
    onChangeScope: (scope) => controller.onChangeScope(path, scope),
    onRemoveFromList: currentListId ? () => controller.onRemoveFromList(path) : undefined,
    onCreateListAndAdd: (name, scope) => controller.onCreateListAndAdd(path, name, scope),
  };
}
