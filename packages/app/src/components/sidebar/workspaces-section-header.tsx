import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  SIDEBAR_DISPLAY_MENU_TRIGGER_SIZE,
  SidebarDisplayPreferencesMenu,
} from "@/components/sidebar/display-preferences/menu";
import { sectionActionSlot } from "@/components/sidebar/sidebar-metrics";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
// Disabled locally: see the comment in WorkspacesSectionHeader below.
// import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";

/**
 * The Workspaces section header. It carries the display menu, which is the way back out of a
 * filter, so a list that a filter emptied still shows it. `ruled` is false when nothing sits
 * above it in the list and the nav separator already draws the line; `peek` is as on
 * `SidebarSectionHeader`.
 */
// `peek` only matters to a collapsible header, so the fork's static one takes it and leaves it.
export function WorkspacesSectionHeader({ ruled }: { ruled: boolean; peek?: boolean }) {
  // Disabled locally: upstream made the main Workspaces section collapsible, which lets an
  // accidental click on the header hide the entire primary workspace list and adds hover/chevron
  // noise to the "Workspaces" label. Keep the upstream wiring commented out so future upstream
  // merges stay straightforward if we ever decide to re-enable it.
  // const collapsed = useSidebarCollapsedSectionsStore((state) => state.collapsedWorkspaces);
  // const toggle = useSidebarCollapsedSectionsStore((state) => state.toggleWorkspacesCollapsed);
  const { t } = useTranslation();
  return (
    <SidebarSectionHeader
      title={t("sidebar.workspaces.title")}
      // collapsed={collapsed}
      // onToggle={toggle}
      ruled={ruled}
      showRule={false}
      testID="sidebar-workspaces-section-header"
      actions={displayMenuAction}
    />
  );
}

function DisplayMenuAction() {
  const { t } = useTranslation();
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <View style={styles.railSlot}>
          <SidebarDisplayPreferencesMenu />
        </View>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="center" offset={8}>
        <Text style={styles.tooltipText}>{t("sidebar.display.trigger")}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

// One element for every render, so the header's `actions` prop keeps its identity.
const displayMenuAction = <DisplayMenuAction />;

const styles = StyleSheet.create((theme) => ({
  railSlot: sectionActionSlot(SIDEBAR_DISPLAY_MENU_TRIGGER_SIZE),
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
}));
