import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
} from "react";
import * as Clipboard from "expo-clipboard";
import { useTranslation } from "react-i18next";
import { withUnistyles } from "react-native-unistyles";
import type { LucideIcon } from "lucide-react-native";
import Copy from "lucide-react-native/icons/copy";
import Globe from "lucide-react-native/icons/globe";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  useContextMenu,
} from "@/components/ui/context-menu";
import { openMentionTag } from "@/composer/mention-ui";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import { useOptionalToast } from "@/contexts/toast-context";
import { useStableEvent } from "@/hooks/use-stable-event";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { chipActionTarget, type ChipActionTarget } from "./actions";

const DEFAULT_TEST_ID = "reference-chip-menu";

const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const ThemedCopy = withUnistyles(Copy);
const ThemedGlobe = withUnistyles(Globe);

interface Point {
  x: number;
  y: number;
}

/** Opens the menu for a chip. False when the chip has no menu, so the platform menu stays. */
export type OpenChipMenu = (badge: ComposerBadgeSpec, point: Point) => boolean;

const ChipMenuContext = createContext<OpenChipMenu | null>(null);

export function useOpenChipMenu(): OpenChipMenu | null {
  return useContext(ChipMenuContext);
}

interface OpenedChip {
  target: ChipActionTarget;
  serverId: string | null;
}

/** One context menu shared by every chip inside a sent message or composer. Adds no view. */
export function ReferenceChipMenu({ children }: { children: ReactNode }): ReactElement {
  const [opened, setOpened] = useState<OpenedChip | null>(null);
  const handleOpenChange = useStableEvent((open: boolean) => {
    if (!open) setOpened(null);
  });
  return (
    <ContextMenu onOpenChange={handleOpenChange}>
      <ChipMenuHost setOpened={setOpened}>{children}</ChipMenuHost>
      {opened ? (
        <ReferenceActionMenuContent target={opened.target} serverId={opened.serverId} />
      ) : null}
    </ContextMenu>
  );
}

function ChipMenuHost({
  setOpened,
  children,
}: {
  setOpened: Dispatch<SetStateAction<OpenedChip | null>>;
  children: ReactNode;
}): ReactElement {
  const menu = useContextMenu();
  const environment = useAssistantFileLinkEnvironment();

  const open = useStableEvent((badge: ComposerBadgeSpec, point: Point) => {
    const target = chipActionTarget(badge, environment.workspaceRoot);
    if (!target) return false;
    setOpened({ target, serverId: badge.serverId ?? environment.serverId ?? null });
    menu.setAnchorRect({ ...point, width: 0, height: 0 });
    menu.setOpen(true);
    return true;
  });

  return <ChipMenuContext.Provider value={open}>{children}</ChipMenuContext.Provider>;
}

/** Menu items for a path, agent, workspace or project reference chip. */
export function ReferenceActionMenuContent({
  target,
  serverId,
  testID = DEFAULT_TEST_ID,
}: {
  target: ChipActionTarget;
  serverId: string | null;
  testID?: string;
}): ReactElement {
  const { t } = useTranslation();
  const toast = useOptionalToast();

  const copyValue = useCallback(
    (value: string, copiedLabel: string) => {
      void Clipboard.setStringAsync(value).then(
        () => toast?.copied(copiedLabel),
        () => toast?.error(t("workspace.tabs.toasts.copyFailed")),
      );
    },
    [t, toast],
  );

  const handleOpen = useStableEvent(() => {
    if (!serverId) return;
    if (target.kind === "agent") {
      openMentionTag(serverId, { kind: "agent", ref: target.agentId });
    } else if (target.kind === "workspace" || target.kind === "project") {
      openMentionTag(serverId, { kind: target.kind, ref: target.path });
    }
  });

  const handleCopyPrimary = useStableEvent(() => {
    if (target.kind === "agent") {
      copyValue(target.agentId, t("workspace.tabs.toasts.agentIdCopiedLabel"));
    } else if (target.kind === "workspace") {
      copyValue(target.path, t("workspace.header.toasts.workspacePathCopiedLabel"));
    } else {
      copyValue(target.path, t("workspace.fileActions.pathCopiedLabel"));
    }
  });

  const handleCopyRelative = useStableEvent(() => {
    if (target.kind === "path" && target.relativePath) {
      copyValue(target.relativePath, t("workspace.fileActions.relativePathCopiedLabel"));
    }
  });

  if (target.kind === "agent") {
    return (
      <ContextMenuContent testID={testID} sheetTitle={target.agentId}>
        {serverId ? (
          <ChipMenuItem icon={ThemedGlobe} onSelect={handleOpen} testID={`${testID}-open`}>
            {t("workspace.linkActions.openInPaseo")}
          </ChipMenuItem>
        ) : null}
        <ChipMenuItem
          icon={ThemedCopy}
          onSelect={handleCopyPrimary}
          testID={`${testID}-copy-agent-id`}
        >
          {t("workspace.tabs.menu.copyAgentId")}
        </ChipMenuItem>
      </ContextMenuContent>
    );
  }

  if (target.kind === "workspace" || target.kind === "project") {
    const copyLabel =
      target.kind === "workspace"
        ? t("workspace.header.actions.copyPath")
        : t("workspace.fileActions.copyPath");
    return (
      <ContextMenuContent testID={testID} sheetTitle={target.path}>
        {serverId ? (
          <ChipMenuItem icon={ThemedGlobe} onSelect={handleOpen} testID={`${testID}-open`}>
            {t("workspace.linkActions.openInPaseo")}
          </ChipMenuItem>
        ) : null}
        <ChipMenuItem icon={ThemedCopy} onSelect={handleCopyPrimary} testID={`${testID}-copy-path`}>
          {copyLabel}
        </ChipMenuItem>
      </ContextMenuContent>
    );
  }

  const showRelative = Boolean(target.relativePath && target.relativePath !== target.path);
  return (
    <ContextMenuContent testID={testID} sheetTitle={target.path}>
      <ChipMenuItem icon={ThemedCopy} onSelect={handleCopyPrimary} testID={`${testID}-copy-path`}>
        {t("workspace.fileActions.copyPath")}
      </ChipMenuItem>
      {showRelative ? (
        <ChipMenuItem
          icon={ThemedCopy}
          onSelect={handleCopyRelative}
          testID={`${testID}-copy-relative-path`}
        >
          {t("workspace.fileActions.copyRelativePath")}
        </ChipMenuItem>
      ) : null}
    </ContextMenuContent>
  );
}

function ChipMenuItem({
  icon: Icon,
  onSelect,
  testID,
  children,
}: {
  icon: ReturnType<typeof withUnistyles<LucideIcon, object>>;
  onSelect: () => void;
  testID: string;
  children: string;
}): ReactElement {
  const leading = useMemo(() => <Icon size={ICON_SIZE.sm} uniProps={mutedIconMapping} />, [Icon]);
  return (
    <ContextMenuItem leading={leading} onSelect={onSelect} testID={testID}>
      {children}
    </ContextMenuItem>
  );
}
