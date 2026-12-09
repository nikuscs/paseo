import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type {
  CheckoutChangelistAction,
  CheckoutChangelistEntry,
  CheckoutChangelistsSnapshot,
} from "@getpaseo/protocol/messages";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useToast } from "@/contexts/toast-context";
import { useFetchQuery } from "@/data/query";
import type { DiffFileHeader } from "@/git/diff-snapshot";
import { checkoutChangelistsQueryKey } from "@/git/query-keys";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import type {
  ChangelistHiddenSummaryItem,
  ChangelistsWarningModel,
} from "./changelists-warning-badge";
import { findMatchingChangelistEntry, partitionFilesByChangelist } from "./match";
import {
  normalizeChangelistScope,
  selectCheckoutChangelistScope,
  useChangelistScopeStore,
  type ChangelistMenuController,
  type ChangelistScope,
} from "./scope";

export type { ChangelistMenuController, ChangelistScope };

const CHECKOUT_CHANGELISTS_STALE_TIME = 15_000;
const EMPTY_HIDDEN_MAP = new Map<string, DiffFileHeader[]>();

type RemoveScope = ChangelistScope | "all";

function toRemoveScope(scopeKind: string): RemoveScope {
  return normalizeChangelistScope(scopeKind);
}

export interface UseCheckoutChangelistsOptions {
  serverId: string;
  cwd: string;
  branch?: string | null;
  enabled?: boolean;
}

export interface UseCheckoutChangelistsResult {
  supported: boolean;
  snapshot: CheckoutChangelistsSnapshot | null;
  defaultScope: ChangelistScope;
  setDefaultScope: (scope: ChangelistScope) => void;
  isLoading: boolean;
  error: Error | null;
  addPaths: (
    paths: string[],
    opts?: { list?: string; scope?: ChangelistScope; remote?: string },
  ) => Promise<void>;
  removePaths: (
    paths: string[],
    opts?: { list?: string; scope?: RemoveScope; branch?: string; remote?: string },
  ) => Promise<void>;
  movePaths: (paths: string[], listId: string) => Promise<void>;
  rescopePaths: (
    paths: string[],
    opts: {
      fromScope: ChangelistScope;
      toScope: ChangelistScope;
      list?: string;
      branch?: string;
      remote?: string;
    },
  ) => Promise<void>;
  createList: (name: string, locked?: boolean) => Promise<void>;
  renameList: (listId: string, name: string) => Promise<void>;
  deleteList: (listId: string, drop?: boolean) => Promise<void>;
  removeEntry: (path: string, entry: CheckoutChangelistEntry | null) => void;
  rescopeEntry: (
    path: string,
    entry: CheckoutChangelistEntry | null,
    nextScope: ChangelistScope,
  ) => void;
  menuController: ChangelistMenuController | undefined;
}

export function useCheckoutChangelists({
  serverId,
  cwd,
  branch,
  enabled = true,
}: UseCheckoutChangelistsOptions): UseCheckoutChangelistsResult {
  const { t } = useTranslation();
  const retainedPanelActive = useRetainedPanelActive();
  const queryClient = useQueryClient();
  const toast = useToast();
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const latestMutationSeqRef = useRef(0);
  const prevBranchRef = useRef<string | null | undefined>(branch);
  const defaultScope = useChangelistScopeStore(
    useMemo(() => selectCheckoutChangelistScope(serverId, cwd), [serverId, cwd]),
  );
  const setScopeInStore = useChangelistScopeStore((state) => state.setScope);
  const setDefaultScope = useCallback(
    (scope: ChangelistScope) => {
      setScopeInStore(serverId, cwd, scope);
    },
    [cwd, serverId, setScopeInStore],
  );

  // COMPAT(checkoutChangelists): added in v0.21.0, remove gate after 2027-06-15.
  const supported = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.checkoutChangelists === true,
  );

  const canFetch = Boolean(cwd) && Boolean(client) && isConnected;
  const queryKey = useMemo(() => checkoutChangelistsQueryKey(serverId, cwd), [serverId, cwd]);

  // Branch-scoped exclusions change when the user or an agent switches branches.
  useEffect(() => {
    if (prevBranchRef.current !== branch) {
      prevBranchRef.current = branch;
      if (supported && canFetch) {
        void queryClient.invalidateQueries({ queryKey });
      }
    }
  }, [branch, canFetch, queryClient, queryKey, supported]);

  const query = useFetchQuery<CheckoutChangelistsSnapshot>({
    queryKey,
    queryFn: async () => {
      if (!client) {
        throw new Error("Host disconnected");
      }
      const payload = await client.getCheckoutChangelists(cwd);
      if (payload.error || !payload.snapshot) {
        throw new Error(payload.error?.message ?? "Failed to load changelists");
      }
      return payload.snapshot;
    },
    enabled: enabled && retainedPanelActive && supported && canFetch,
    staleTimeMs: CHECKOUT_CHANGELISTS_STALE_TIME,
    dataShape: "value",
  });

  const runUpdate = useCallback(
    async (action: CheckoutChangelistAction) => {
      if (!client || !cwd) return;
      const seq = ++latestMutationSeqRef.current;
      try {
        const payload = await client.updateCheckoutChangelists(cwd, action);
        if (payload.error || !payload.snapshot) {
          toast.error(payload.error?.message ?? "Failed to update changelist");
          void queryClient.invalidateQueries({ queryKey });
          return;
        }
        // Ignore stale snapshots from an earlier concurrent mutation, but refresh to stay coherent.
        if (seq === latestMutationSeqRef.current) {
          queryClient.setQueryData(queryKey, payload.snapshot);
        } else {
          void queryClient.invalidateQueries({ queryKey });
        }
        // Global/repo/branch rules affect other open workspaces on the same host.
        void queryClient.invalidateQueries({
          predicate: (q) =>
            q.queryKey[0] === "checkout-changelists" &&
            q.queryKey[1] === serverId &&
            q.queryKey[2] !== cwd,
        });
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : String(cause));
        void queryClient.invalidateQueries({ queryKey });
      }
    },
    [client, cwd, queryClient, queryKey, serverId, toast],
  );

  const addPaths = useCallback(
    (
      paths: string[],
      opts?: { list?: string; scope?: "branch" | "repo" | "local" | "global"; remote?: string },
    ) =>
      runUpdate({
        kind: "add_paths",
        paths,
        list: opts?.list,
        scope: opts?.scope,
        remote: opts?.remote,
      }),
    [runUpdate],
  );

  const removePaths = useCallback(
    (
      paths: string[],
      opts?: { list?: string; scope?: RemoveScope; branch?: string; remote?: string },
    ) =>
      runUpdate({
        kind: "remove_paths",
        paths,
        list: opts?.list,
        scope: opts?.scope ?? "branch",
        branch: opts?.branch,
        remote: opts?.remote,
      }),
    [runUpdate],
  );

  const movePaths = useCallback(
    (paths: string[], listId: string) => runUpdate({ kind: "move_paths", paths, list: listId }),
    [runUpdate],
  );

  const rescopePaths = useCallback(
    (
      paths: string[],
      opts: {
        fromScope: ChangelistScope;
        toScope: ChangelistScope;
        list?: string;
        branch?: string;
        remote?: string;
      },
    ) =>
      runUpdate({
        kind: "rescope_paths",
        paths,
        fromScope: opts.fromScope,
        toScope: opts.toScope,
        list: opts.list,
        branch: opts.branch,
        remote: opts.remote,
      }),
    [runUpdate],
  );

  const createList = useCallback(
    (name: string, locked = true) => runUpdate({ kind: "create_list", name, locked }),
    [runUpdate],
  );

  const renameList = useCallback(
    (listId: string, name: string) => runUpdate({ kind: "rename_list", list: listId, name }),
    [runUpdate],
  );

  const deleteList = useCallback(
    (listId: string, drop = false) => runUpdate({ kind: "delete_list", list: listId, drop }),
    [runUpdate],
  );

  const snapshot: CheckoutChangelistsSnapshot | null = supported ? (query.data ?? null) : null;

  const removeEntry = useCallback(
    (path: string, entry: CheckoutChangelistEntry | null) => {
      if (!entry) {
        void removePaths([path], { scope: "branch" });
        return;
      }
      const runRemove = () => {
        // Remove only the exact matched pattern in its own scope/branch (never wipe other scopes).
        void removePaths([entry.pattern], {
          list: entry.list,
          scope: toRemoveScope(entry.scopeKind),
          branch: entry.scopeKind === "branch" ? entry.scopeKey : undefined,
          remote: entry.repoKey ?? undefined,
        });
      };
      const patternNoSlash = entry.pattern.replace(/\/+$/, "");
      const pathNoSlash = path.replace(/\/+$/, "");
      if (patternNoSlash !== pathNoSlash) {
        void (async () => {
          const confirmed = await confirmDialog({
            title: t("workspace.git.diff.changelists.confirmRemovePatternTitle"),
            message: t("workspace.git.diff.changelists.confirmRemovePatternMessage", {
              pattern: entry.pattern,
            }),
            confirmLabel: t("workspace.git.diff.changelists.confirmRemovePatternConfirm"),
            cancelLabel: t("workspace.git.diff.changelists.confirmDeleteCancel"),
            destructive: true,
          });
          if (confirmed) {
            runRemove();
          }
        })();
        return;
      }
      runRemove();
    },
    [removePaths, t],
  );

  const rescopeEntry = useCallback(
    (_path: string, entry: CheckoutChangelistEntry | null, nextScope: ChangelistScope) => {
      if (!entry) {
        setDefaultScope(nextScope);
        return;
      }
      const fromScope = normalizeChangelistScope(entry.scopeKind);
      if (fromScope !== nextScope) {
        void rescopePaths([entry.pattern], {
          fromScope,
          toScope: nextScope,
          list: entry.list,
          branch: entry.scopeKind === "branch" ? entry.scopeKey : undefined,
          remote: entry.repoKey ?? undefined,
        });
      }
    },
    [rescopePaths, setDefaultScope],
  );

  const menuController = useMemo<ChangelistMenuController | undefined>(() => {
    if (!supported || !snapshot) return undefined;
    return {
      lists: snapshot.lists,
      defaultScope,
      getCurrentListId: (path: string) =>
        findMatchingChangelistEntry(path, snapshot.entries)?.list ?? null,
      getCurrentScope: (path: string) => {
        const existing = findMatchingChangelistEntry(path, snapshot.entries);
        return existing ? normalizeChangelistScope(existing.scopeKind) : defaultScope;
      },
      onAddToList: (path: string, listId: string, scope?: ChangelistScope) => {
        const existing = findMatchingChangelistEntry(path, snapshot.entries);
        if (existing) {
          // Move the matched pattern itself so glob/folder rules transfer cleanly.
          void movePaths([existing.pattern], listId);
        } else {
          void addPaths([path], { list: listId, scope: scope ?? defaultScope });
        }
      },
      onChangeScope: (path: string, nextScope: ChangelistScope) => {
        const existing = findMatchingChangelistEntry(path, snapshot.entries);
        rescopeEntry(path, existing, nextScope);
      },
      onRemoveFromList: (path: string) => {
        const existing = findMatchingChangelistEntry(path, snapshot.entries);
        removeEntry(path, existing);
      },
      onCreateListAndAdd: (path: string, name: string, scope?: ChangelistScope) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        const existing = findMatchingChangelistEntry(path, snapshot.entries);
        if (existing) {
          void movePaths([existing.pattern], trimmed);
        } else {
          void addPaths([path], { list: trimmed, scope: scope ?? defaultScope });
        }
      },
    };
  }, [addPaths, defaultScope, movePaths, removeEntry, rescopeEntry, snapshot, supported]);

  return {
    supported,
    snapshot,
    defaultScope,
    setDefaultScope,
    isLoading: query.isLoading,
    error: query.error ?? null,
    addPaths,
    removePaths,
    movePaths,
    rescopePaths,
    createList,
    renameList,
    deleteList,
    removeEntry,
    rescopeEntry,
    menuController,
  };
}

/** Bundles Changes-pane partitioning, warning popover model, and section callbacks cleanly. */
export function useChangesChangelists<TDiff extends { path: string }>({
  serverId,
  cwd,
  branch,
  enabled,
  isUncommittedMode,
  diffFiles,
  treeFiles,
  onShowChangelists,
}: {
  serverId: string;
  cwd: string;
  branch?: string | null;
  enabled: boolean;
  isUncommittedMode: boolean;
  diffFiles: TDiff[];
  treeFiles: DiffFileHeader[];
  onShowChangelists?: () => void;
}) {
  const changelists = useCheckoutChangelists({ serverId, cwd, branch, enabled });
  const active = changelists.supported && isUncommittedMode && changelists.snapshot !== null;

  const partitionedDiff = useMemo(
    () => (active ? partitionFilesByChangelist(diffFiles, changelists.snapshot) : null),
    [active, changelists.snapshot, diffFiles],
  );
  const partitionedTree = useMemo(
    () => (active ? partitionFilesByChangelist(treeFiles, changelists.snapshot) : null),
    [active, changelists.snapshot, treeFiles],
  );

  const warning = useMemo<ChangelistsWarningModel | null>(() => {
    if (!active || !changelists.snapshot || !partitionedTree) return null;
    if (partitionedTree.hiddenFiles.length === 0) return null;
    const byList: ChangelistHiddenSummaryItem[] = [];
    for (const list of changelists.snapshot.lists) {
      const count = partitionedTree.hiddenByListId.get(list.id)?.length ?? 0;
      if (count > 0) {
        byList.push({ id: list.id, name: list.name, changedCount: count });
      }
    }
    if (byList.length === 0) return null;
    return {
      totalHiddenCount: partitionedTree.hiddenFiles.length,
      byList,
      onShowChangelists,
    };
  }, [active, changelists.snapshot, onShowChangelists, partitionedTree]);

  const onDropPathToList = useCallback(
    (path: string, listId: string) => {
      if (changelists.menuController) {
        changelists.menuController.onAddToList(path, listId);
      } else {
        void changelists.addPaths([path], { list: listId });
      }
    },
    [changelists],
  );
  const onRemovePath = useCallback(
    (path: string, entry?: CheckoutChangelistEntry | null) => {
      if (entry) {
        changelists.removeEntry(path, entry);
      } else if (changelists.menuController) {
        changelists.menuController.onRemoveFromList(path);
      } else {
        void changelists.removePaths([path], { scope: "branch" });
      }
    },
    [changelists],
  );
  const onCreateList = useCallback(
    (name: string) => {
      void changelists.createList(name, true);
    },
    [changelists],
  );
  const onRenameList = useCallback(
    (listId: string, name: string) => {
      void changelists.renameList(listId, name);
    },
    [changelists],
  );
  const onDeleteList = useCallback(
    (listId: string, drop: boolean) => {
      void changelists.deleteList(listId, drop);
    },
    [changelists],
  );
  const onChangePathScope = useCallback(
    (path: string, scope: ChangelistScope, entry?: CheckoutChangelistEntry | null) => {
      if (entry) {
        changelists.rescopeEntry(path, entry, scope);
      } else if (changelists.menuController) {
        changelists.menuController.onChangeScope(path, scope);
      } else {
        changelists.setDefaultScope(scope);
      }
    },
    [changelists],
  );
  const onCreateListAndAdd = useCallback(
    (path: string, name: string, scope?: ChangelistScope) => {
      if (changelists.menuController) {
        changelists.menuController.onCreateListAndAdd(path, name, scope);
      } else {
        void changelists.addPaths([path], { list: name, scope: scope ?? changelists.defaultScope });
      }
    },
    [changelists],
  );

  return {
    supported: changelists.supported,
    snapshot: changelists.snapshot,
    defaultScope: changelists.defaultScope,
    setDefaultScope: changelists.setDefaultScope,
    menuController: changelists.menuController,
    hasHiddenFiles: Boolean(partitionedTree && partitionedTree.hiddenFiles.length > 0),
    unhiddenDiffFiles: partitionedDiff ? partitionedDiff.visibleFiles : diffFiles,
    unhiddenTreeFiles: partitionedTree ? partitionedTree.visibleFiles : treeFiles,
    hiddenByListId: partitionedTree?.hiddenByListId ?? EMPTY_HIDDEN_MAP,
    warning,
    onDropPathToList,
    onChangePathScope,
    onRemovePath,
    onCreateList,
    onRenameList,
    onDeleteList,
    onCreateListAndAdd,
  };
}
