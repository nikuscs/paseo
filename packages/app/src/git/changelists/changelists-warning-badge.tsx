import { useMemo, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import AlertTriangle from "lucide-react-native/icons/triangle-alert";
import ListChecks from "lucide-react-native/icons/list-checks";
import { useTranslation } from "react-i18next";
import { bySizing } from "@/components/ui/control-geometry";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MenuTriggerState } from "@/components/ui/menu";
import { ICON_SIZE, type Theme } from "@/styles/theme";

const ThemedAlertTriangle = withUnistyles(AlertTriangle);
const ThemedListChecks = withUnistyles(ListChecks);

const warningColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotWarning });
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

function warningTriggerStyle({ hovered, pressed, open }: MenuTriggerState) {
  return [styles.trigger, (hovered || pressed || open) && styles.triggerActive];
}

export interface ChangelistHiddenSummaryItem {
  id: string;
  name: string;
  changedCount: number;
}

export interface ChangelistsWarningModel {
  totalHiddenCount: number;
  byList: readonly ChangelistHiddenSummaryItem[];
  onShowChangelists?: () => void;
}

export function ChangelistsWarningBadge({
  model,
}: {
  model: ChangelistsWarningModel;
}): ReactElement | null {
  const { t } = useTranslation();

  const showIcon = useMemo(
    () => <ThemedListChecks size={ICON_SIZE.sm} uniProps={mutedColorMapping} />,
    [],
  );

  if (model.totalHiddenCount <= 0) {
    return null;
  }

  return (
    <DropdownMenu compactMode="sheet">
      <DropdownMenuTrigger
        accessibilityRole="button"
        accessibilityLabel={t("workspace.git.diff.changelists.warningLabel", {
          count: model.totalHiddenCount,
        })}
        style={warningTriggerStyle}
        testID="changes-changelists-warning"
      >
        <ThemedAlertTriangle size={14} strokeWidth={2} uniProps={warningColorMapping} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        width={256}
        sheetTitle={t("workspace.git.diff.changelists.title")}
        testID="changes-changelists-warning-popover"
      >
        <View style={styles.headerBlock}>
          <Text style={styles.headerTitle}>
            {t("workspace.git.diff.changelists.warningHeader", {
              count: model.totalHiddenCount,
            })}
          </Text>
          <Text style={styles.headerDescription}>
            {t("workspace.git.diff.changelists.warningDescription")}
          </Text>
        </View>
        <DropdownMenuSeparator />
        <View style={styles.listRows}>
          {model.byList.map((item) => (
            <View key={item.id} style={styles.listRow}>
              <View style={styles.listRowLeft}>
                <Text style={styles.listName} numberOfLines={1}>
                  {item.name}
                </Text>
              </View>
              <Text style={styles.listCount}>
                {t("workspace.git.diff.changelists.warningListCount", {
                  count: item.changedCount,
                })}
              </Text>
            </View>
          ))}
        </View>
        {model.onShowChangelists ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              leading={showIcon}
              onSelect={model.onShowChangelists}
              testID="changes-changelists-warning-show"
            >
              {t("workspace.git.diff.changelists.showChangelists")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const styles = StyleSheet.create((theme) => ({
  trigger: {
    width: bySizing({ touch: 32, pointer: 24 }),
    height: bySizing({ touch: 32, pointer: 24 }),
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.borderRadius.sm,
  },
  triggerActive: {
    backgroundColor: theme.colors.interactionHighlight,
  },
  headerBlock: {
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    gap: 2,
  },
  headerTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: theme.colors.foreground,
  },
  headerDescription: {
    fontSize: 11,
    lineHeight: 15,
    color: theme.colors.foregroundMuted,
  },
  listRows: {
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
    gap: 4,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    paddingVertical: 2,
  },
  listRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  listName: {
    fontSize: 12,
    color: theme.colors.foreground,
    flexShrink: 1,
  },
  listCount: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
    color: theme.colors.foregroundMuted,
  },
}));
