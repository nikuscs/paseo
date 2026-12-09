import { useMemo, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useMenuContext } from "@/components/ui/menu";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { CHANGELIST_SCOPES, type ChangelistScope } from "./scope";

export function getChangelistScopeLabel(t: TFunction, scope: ChangelistScope): string {
  switch (scope) {
    case "repo":
      return t("workspace.git.diff.changelists.scopes.repo");
    case "local":
      return t("workspace.git.diff.changelists.scopes.local");
    case "global":
      return t("workspace.git.diff.changelists.scopes.global");
    case "branch":
      return t("workspace.git.diff.changelists.scopes.branch");
  }
}

function getChangelistScopeDescription(t: TFunction, scope: ChangelistScope): string {
  switch (scope) {
    case "repo":
      return t("workspace.git.diff.changelists.scopes.repoDescription");
    case "local":
      return t("workspace.git.diff.changelists.scopes.localDescription");
    case "global":
      return t("workspace.git.diff.changelists.scopes.globalDescription");
    case "branch":
      return t("workspace.git.diff.changelists.scopes.branchDescription");
  }
}

export function ChangelistScopeSegmentPicker({
  currentScope,
  onSelectScope,
  testIDPrefix,
}: {
  currentScope: ChangelistScope;
  onSelectScope: (scope: ChangelistScope) => void;
  testIDPrefix?: string;
}): ReactElement {
  const { t } = useTranslation();
  const menu = useMenuContext("ChangelistScopeSegmentPicker");
  const isSheet = menu.presentation === "sheet";

  const options = useMemo<SegmentedControlOption<ChangelistScope>[]>(
    () =>
      CHANGELIST_SCOPES.map((scope) => ({
        value: scope,
        label: getChangelistScopeLabel(t, scope),
        testID: testIDPrefix ? `${testIDPrefix}-scope-${scope}` : undefined,
      })),
    [t, testIDPrefix],
  );

  const containerStyle = useMemo(
    () => [
      styles.segmentContainer,
      isSheet ? styles.segmentContainerSheet : styles.segmentContainerPopover,
    ],
    [isSheet],
  );

  return (
    <View style={containerStyle}>
      <SegmentedControl
        options={options}
        value={currentScope}
        onValueChange={onSelectScope}
        size="sm"
        fill
        testID={testIDPrefix ? `${testIDPrefix}-scope-segmented` : undefined}
      />
      <Text style={styles.segmentHint} numberOfLines={1}>
        {getChangelistScopeDescription(t, currentScope)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  segmentContainer: {
    paddingHorizontal: theme.spacing[2],
    paddingTop: theme.spacing[1.5],
    paddingBottom: theme.spacing[1],
    gap: theme.spacing[1.5],
  },
  segmentContainerPopover: {
    minWidth: 268,
  },
  segmentContainerSheet: {
    width: "100%",
  },
  segmentHint: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    paddingHorizontal: theme.spacing[1],
  },
}));
