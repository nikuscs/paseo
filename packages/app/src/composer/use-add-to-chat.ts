import { useCallback, useMemo } from "react";
import { agentComposer } from "@/composer/agent-composer";
import { resolveFocusedChatTarget } from "@/composer/focused-chat-target";
import { badgeMemory } from "@/composer/input/badge-memory";
import { agentMentionBadge, type ComposerBadgeSpec } from "@/composer/mentions";
import { useTranslation } from "react-i18next";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useDraftStore } from "@/stores/draft-store";
import { usePanelStore } from "@/stores/panel-store";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { revealWorkspaceTab } from "@/workspace-tabs/navigation";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";

export interface AddToChat {
  serverId: string;
  /** The running agent the chat belongs to, so an agent is never added to its own chat. */
  agentId: string | null;
  /** Appends the badge's tag to the prompt, like a command picked outside the input. */
  add: (badge: ComposerBadgeSpec) => void;
}

/**
 * The chat a workspace shows, for "Add to chat" on things outside it, or null when it shows
 * none. The tag goes through the draft, which a mounted composer shows at once and an unmounted
 * one finds when it mounts.
 */
export function useAddToChat(
  workspace: { serverId: string; workspaceId: string } | null,
): AddToChat | null {
  const isCompact = useIsCompactFormFactor();
  const workspaceKey = workspace ? buildWorkspaceTabPersistenceKey(workspace) : null;
  const layout = useWorkspaceLayoutStore((state) =>
    workspaceKey ? state.layoutByWorkspace[workspaceKey] : undefined,
  );
  const serverId = workspace?.serverId ?? null;
  const chat = useMemo(
    () => (serverId ? resolveFocusedChatTarget({ serverId, layout }) : null),
    [serverId, layout],
  );
  const add = useCallback(
    (badge: ComposerBadgeSpec) => {
      if (!chat || !serverId || !workspaceKey) return;
      // The `$` menu's pick remembers its badge the same way, so the pill gets the same icon.
      badgeMemory.remember({ ...badge, serverId });
      const drafts = useDraftStore.getState();
      drafts.flushDraftText(chat.draftKey);
      void drafts.hydrateDraftInput({ draftKey: chat.draftKey }).then((draft) => {
        const text = draft?.text ?? "";
        const next = `${text}${text && !/\s$/.test(text) ? " " : ""}${badge.text} `;
        drafts.replaceDraftText({ draftKey: chat.draftKey, text: next });
        revealWorkspaceTab(workspaceKey, chat.tabId);
        if (isCompact) {
          usePanelStore.getState().showMobileAgent();
          return;
        }
        if (chat.agentId) {
          const end = { start: next.length, end: next.length };
          void agentComposer(serverId, chat.agentId)
            .focus({ selection: end })
            .catch(() => undefined);
        }
        return;
      });
    },
    [chat, isCompact, serverId, workspaceKey],
  );
  return useMemo(
    () => (chat && serverId ? { serverId, agentId: chat.agentId, add } : null),
    [add, chat, serverId],
  );
}

/** "Add to chat" for an agent of the workspace; absent for the chat's own agent. */
export function useAddAgentToChat(
  workspace: { serverId: string; workspaceId: string },
  agentId: string | null,
): (() => void) | undefined {
  const { t } = useTranslation();
  const addToChat = useAddToChat(workspace);
  return useMemo(() => {
    if (!addToChat || !agentId || agentId === addToChat.agentId) return undefined;
    return () => {
      const agent = useSessionStore.getState().sessions[addToChat.serverId]?.agents.get(agentId);
      if (agent) addToChat.add(agentMentionBadge(agent, t("agentAutocomplete.untitledAgent")));
    };
  }, [addToChat, agentId, t]);
}
