import { SidebarViewPicker } from "@/plugins/sidebar-view";
import { useCallback, useMemo, type ComponentType, type ReactElement } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { LucideIcon } from "lucide-react-native";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Blocks from "lucide-react-native/icons/blocks";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CircleGauge from "lucide-react-native/icons/circle-gauge";
import CircleHelp from "lucide-react-native/icons/circle-question-mark";
import FolderPlus from "lucide-react-native/icons/folder-plus";
import Gauge from "lucide-react-native/icons/gauge";
import History from "lucide-react-native/icons/rotate-ccw-clock";
import Plus from "lucide-react-native/icons/plus";
import Search from "lucide-react-native/icons/search";
import Server from "lucide-react-native/icons/server";
import SquarePen from "lucide-react-native/icons/square-pen";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { CONTROL_HEIGHTS } from "@/components/ui/control-geometry";
import { Shortcut } from "@/components/ui/shortcut";
import { Switch } from "@/components/ui/switch";
import { useAppSettings } from "@/hooks/use-settings";
import { useShortcutKeys } from "@/keyboard";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import {
  builtinSidebarNavLabelKey,
  builtinSidebarNavShortcutAction,
  sidebarFooterIconLabelKey,
  sidebarFooterIconShortcutAction,
  type BuiltinSidebarItemId,
  type SidebarFooterIconId,
  type SidebarFooterIconItem,
  type SidebarNavItem,
  type SidebarSection,
} from "@/sidebar-nav/model";
import { pluginIconComponent, serializablePluginIcon } from "@/plugins/icons";
import { useSidebarFooterIcons, useSidebarNavItems } from "@/sidebar-nav/use-sidebar-nav-items";
import { settingsStyles } from "@/styles/settings";
import { ICON_SIZE, type Theme } from "@/styles/theme";

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const ThemedArrowUp = withUnistyles(ArrowUp);
const ThemedArrowDown = withUnistyles(ArrowDown);

const moveUpIcon = <ThemedArrowUp size={ICON_SIZE.sm} uniProps={mutedColorMapping} />;
const moveDownIcon = <ThemedArrowDown size={ICON_SIZE.sm} uniProps={mutedColorMapping} />;

const BUILTIN_ICONS: Record<BuiltinSidebarItemId, LucideIcon> = {
  "new-workspace": Plus,
  "new-agent": SquarePen,
  history: History,
  search: Search,
  schedules: CalendarClock,
  usage: Gauge,
};

const FOOTER_ICONS: Record<SidebarFooterIconId, LucideIcon> = {
  "add-project": FolderPlus,
  usage: CircleGauge,
  hosts: Server,
  help: CircleHelp,
};

/**
 * Plugin items register no icon, so they share this one; a legacy `addSidebarItem` keeps its own.
 * So does a footer icon drawn by a plugin component, which only renders inside its plugin's runtime.
 */
const PLUGIN_ICON = Blocks;

type NavIconComponent = ComponentType<{ size: number; color: string }>;

function NavIcon({ Icon, color = "" }: { Icon: NavIconComponent; color?: string }) {
  return <Icon size={ICON_SIZE.md} color={color} />;
}

const ThemedNavIcon = withUnistyles(NavIcon);

function navItemIcon(item: SidebarNavItem): NavIconComponent {
  if (item.kind === "builtin") return BUILTIN_ICONS[item.id];
  return item.group.kind === "legacy" ? pluginIconComponent(item.group.icon) : PLUGIN_ICON;
}

function navItemLabel(t: TFunction, item: SidebarNavItem): string {
  return item.kind === "builtin" ? t(builtinSidebarNavLabelKey(item.id)) : item.group.title;
}

/** Own component so the row can stay hook-free about which items have a shortcut. */
function NavItemShortcut({ action }: { action: string | null }): ReactElement | null {
  const chord = useShortcutKeys(action);
  return chord ? <Shortcut chord={chord} /> : null;
}

interface SidebarListRowItem {
  key: string;
  visible: boolean;
  label: string;
  Icon: NavIconComponent;
  shortcutAction: string | null;
}

interface SidebarNavRowProps {
  item: SidebarListRowItem;
  isFirst: boolean;
  isLast: boolean;
  /** Pinned rows can be hidden but not moved, and draw no move buttons. */
  isMovable?: boolean;
  onMove: (key: string, direction: "up" | "down") => void;
  onSetVisible: (key: string, visible: boolean) => void;
}

function SidebarNavRow({
  item,
  isFirst,
  isLast,
  isMovable = true,
  onMove,
  onSetVisible,
}: SidebarNavRowProps): ReactElement {
  const { t } = useTranslation();
  const { label } = item;

  const handleMoveUp = useCallback(() => onMove(item.key, "up"), [item.key, onMove]);
  const handleMoveDown = useCallback(() => onMove(item.key, "down"), [item.key, onMove]);
  const handleVisibleChange = useCallback(
    (visible: boolean) => onSetVisible(item.key, visible),
    [item.key, onSetVisible],
  );

  const rowStyle = useMemo(
    () => [settingsStyles.row, isFirst ? null : settingsStyles.rowBorder, styles.row],
    [isFirst],
  );

  return (
    <View style={rowStyle} testID={`sidebar-nav-item-${item.key}`}>
      <View style={styles.rowMain}>
        <ThemedNavIcon Icon={item.Icon} uniProps={mutedColorMapping} />
        <Text style={settingsStyles.rowTitle} numberOfLines={1}>
          {label}
        </Text>
        <NavItemShortcut action={item.shortcutAction} />
      </View>
      <View style={styles.rowActions}>
        {isMovable ? (
          <>
            <Button
              variant="ghost"
              leftIcon={moveUpIcon}
              onPress={handleMoveUp}
              disabled={isFirst}
              accessibilityLabel={t("settings.appearance.sidebar.moveUp")}
              testID={`sidebar-nav-move-up-${item.key}`}
            />
            <Button
              variant="ghost"
              leftIcon={moveDownIcon}
              onPress={handleMoveDown}
              disabled={isLast}
              accessibilityLabel={t("settings.appearance.sidebar.moveDown")}
              testID={`sidebar-nav-move-down-${item.key}`}
            />
          </>
        ) : null}
        <Switch
          value={item.visible}
          onValueChange={handleVisibleChange}
          accessibilityLabel={label}
          testID={`sidebar-nav-toggle-${item.key}`}
        />
      </View>
    </View>
  );
}

const SECTION_COPY = {
  header: {
    title: "settings.appearance.sidebar.header.title",
    info: "settings.appearance.sidebar.header.description",
  },
  footer: {
    title: "settings.appearance.sidebar.footer.title",
    info: "settings.appearance.sidebar.footer.description",
  },
} as const satisfies Record<SidebarSection, { title: string; info: string }>;

function SidebarItemsCard({ section }: { section: SidebarSection }): ReactElement {
  const { t } = useTranslation();
  const { items, setVisible, move } = useSidebarNavItems(section);
  const rows = useMemo(
    () =>
      items.map(
        (item): SidebarListRowItem => ({
          key: item.key,
          visible: item.visible,
          label: navItemLabel(t, item),
          Icon: navItemIcon(item),
          shortcutAction: item.kind === "builtin" ? builtinSidebarNavShortcutAction(item.id) : null,
        }),
      ),
    [items, t],
  );

  return (
    <SettingsSection
      title={t(SECTION_COPY[section].title)}
      info={t(SECTION_COPY[section].info)}
      testID={`sidebar-nav-section-${section}`}
    >
      {section === "header" ? <SidebarNavCompactCard /> : null}
      <View style={settingsStyles.card}>
        {rows.map((item, index) => (
          <SidebarNavRow
            key={item.key}
            item={item}
            isFirst={index === 0}
            isLast={index === rows.length - 1}
            onMove={move}
            onSetVisible={setVisible}
          />
        ))}
      </View>
    </SettingsSection>
  );
}

/** Draws the header items as one row: Search, then the others as icons in the list's order. */
function SidebarNavCompactCard(): ReactElement {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  const handleChange = useCallback(
    (sidebarNavCompact: boolean) => {
      void updateSettings({ sidebarNavCompact });
    },
    [updateSettings],
  );
  return (
    <View style={[settingsStyles.card, styles.compactCard]}>
      <View style={settingsStyles.row}>
        <View style={settingsStyles.rowContent}>
          <Text style={settingsStyles.rowTitle}>
            {t("settings.appearance.sidebar.header.compact")}
          </Text>
          <Text style={settingsStyles.rowHint}>
            {t("settings.appearance.sidebar.header.compactHint")}
          </Text>
        </View>
        <Switch
          value={settings.sidebarNavCompact}
          onValueChange={handleChange}
          accessibilityLabel={t("settings.appearance.sidebar.header.compact")}
          testID="sidebar-nav-compact-toggle"
        />
      </View>
    </View>
  );
}

function footerIconRow(t: TFunction, item: SidebarFooterIconItem): SidebarListRowItem {
  if (item.kind === "builtin") {
    return {
      key: item.key,
      visible: item.visible,
      label: t(sidebarFooterIconLabelKey(item.id)),
      Icon: FOOTER_ICONS[item.id],
      shortcutAction: sidebarFooterIconShortcutAction(item.id),
    };
  }
  const icon = serializablePluginIcon(item.group.targets[0].button.icon);
  return {
    key: item.key,
    visible: item.visible,
    label: item.group.title,
    Icon: icon === null ? PLUGIN_ICON : pluginIconComponent(icon),
    shortcutAction: null,
  };
}

/**
 * The footer's bottom row of icons. Help and support is listed last without move buttons, since it
 * stays beside Settings; Settings itself always shows and is not listed.
 */
function SidebarFooterIconsCard(): ReactElement {
  const { t } = useTranslation();
  const { items, pinned, setVisible, move } = useSidebarFooterIcons();
  const rows = useMemo(() => items.map((item) => footerIconRow(t, item)), [items, t]);
  const pinnedRows = useMemo(() => pinned.map((item) => footerIconRow(t, item)), [pinned, t]);

  return (
    <SettingsSection
      title={t("settings.appearance.sidebar.footerIcons.title")}
      info={t("settings.appearance.sidebar.footerIcons.description")}
      testID="sidebar-nav-section-footer-icons"
    >
      <View style={settingsStyles.card}>
        {rows.map((item, index) => (
          <SidebarNavRow
            key={item.key}
            item={item}
            isFirst={index === 0}
            isLast={index === rows.length - 1}
            onMove={move}
            onSetVisible={setVisible}
          />
        ))}
        {pinnedRows.map((item, index) => (
          <SidebarNavRow
            key={item.key}
            item={item}
            isFirst={rows.length === 0 && index === 0}
            isLast
            isMovable={false}
            onMove={move}
            onSetVisible={setVisible}
          />
        ))}
      </View>
    </SettingsSection>
  );
}

/** Settings > Sidebar: one card per section, then the footer's bottom row of icons. */
export function SidebarNavSection(): ReactElement {
  return (
    <>
      <SidebarViewPicker />
      <SidebarItemsCard section="header" />
      <SidebarItemsCard section="footer" />
      <SidebarFooterIconsCard />
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  compactCard: {
    marginBottom: theme.spacing[3],
  },
  row: {
    gap: theme.spacing[2],
  },
  rowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  // As tall as the move buttons, so a pinned row without them matches the rows around it.
  rowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    minHeight: CONTROL_HEIGHTS.md,
  },
}));
