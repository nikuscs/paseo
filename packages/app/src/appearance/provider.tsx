import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { UnistylesRuntime } from "react-native-unistyles";
import {
  DEFAULT_THEME_PREFERENCE,
  resolveContentMaxWidth,
  useAppSettings,
  type AppSettings,
} from "@/hooks/use-settings";
import { usePluginCatalogStatus } from "@/plugins/registry";
import {
  buildPluginTheme,
  rememberPluginThemeHost,
  usePluginThemeCatalog,
  type PluginThemeOption,
} from "@/plugins/themes";
import { savedThemeStandIn, useSavedPluginTheme } from "@/plugins/themes/saved-theme";
import type { Theme } from "@/styles/theme";
import { PLUGIN_THEME_NAMES, PLUGIN_THEME_PREFERENCE, THEME_TO_UNISTYLES } from "@/styles/theme";
import { applyAppearance } from "./apply";
import { AppearanceSystemBars } from "./system-bars";

interface ContributedThemes {
  options: PluginThemeOption[];
  selected: PluginThemeOption | null;
  /** A plugin theme is painted: the selected one, or the saved one while its host loads. */
  painted: boolean;
  select: (option: PluginThemeOption) => void;
}

interface ApplyThemeInput {
  preference: AppSettings["theme"];
  pluginTheme: Theme | null;
}

const ContributedThemesContext = createContext<ContributedThemes | null>(null);

function applyTheme({ preference, pluginTheme }: ApplyThemeInput): void {
  if (pluginTheme) {
    const themeName = PLUGIN_THEME_NAMES[pluginTheme.colorScheme];
    UnistylesRuntime.updateTheme(themeName, () => pluginTheme);
    UnistylesRuntime.setAdaptiveThemes(false);
    UnistylesRuntime.setTheme(themeName);
    return;
  }

  const builtInPreference =
    preference === PLUGIN_THEME_PREFERENCE ? DEFAULT_THEME_PREFERENCE : preference;
  if (builtInPreference === "auto") {
    UnistylesRuntime.setAdaptiveThemes(true);
    return;
  }

  UnistylesRuntime.setAdaptiveThemes(false);
  UnistylesRuntime.setTheme(THEME_TO_UNISTYLES[builtInPreference]);
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const { settings, updateSettings, isLoading } = useAppSettings();
  const [hasAppliedAppearance, setHasAppliedAppearance] = useState(false);
  const options = usePluginThemeCatalog();
  const selected = useMemo(() => {
    if (settings.theme !== PLUGIN_THEME_PREFERENCE) return null;
    return options.find((option) => option.id === settings.pluginThemeId) ?? null;
  }, [options, settings.pluginThemeId, settings.theme]);

  // Boot paints the last plugin theme until its host's catalog loads, instead of flashing the
  // default theme first.
  const savedTheme = useSavedPluginTheme();
  const { save: saveTheme } = savedTheme;
  const savedCatalogStatus = usePluginCatalogStatus(savedTheme.saved?.serverId ?? "");
  const standIn = savedThemeStandIn({
    pluginThemeId: settings.theme === PLUGIN_THEME_PREFERENCE ? settings.pluginThemeId : null,
    saved: savedTheme.saved,
    catalogStatus: savedCatalogStatus,
  });
  const standInContribution = selected ? null : (standIn?.contribution ?? null);
  const pluginTheme = useMemo(
    () => selected?.theme ?? (standInContribution ? buildPluginTheme(standInContribution) : null),
    [selected, standInContribution],
  );
  useEffect(() => {
    if (selected) saveTheme(selected);
  }, [saveTheme, selected]);
  const loading = isLoading || savedTheme.isLoading;

  const contentMaxWidth = resolveContentMaxWidth(settings);
  useEffect(() => {
    if (loading) return;
    applyTheme({ preference: settings.theme, pluginTheme });
    applyAppearance({
      uiFontFamily: settings.uiFontFamily,
      monoFontFamily: settings.monoFontFamily,
      uiBaseFontSize: settings.uiBaseFontSize,
      contentFontSize: settings.contentFontSize,
      codeFontSize: settings.codeFontSize,
      contentMaxWidth,
      syntaxTheme: settings.syntaxTheme,
    });
    setHasAppliedAppearance(true);
  }, [
    loading,
    pluginTheme,
    settings.theme,
    settings.uiFontFamily,
    settings.monoFontFamily,
    settings.uiBaseFontSize,
    settings.contentFontSize,
    settings.codeFontSize,
    contentMaxWidth,
    settings.syntaxTheme,
  ]);

  const select = useCallback(
    (option: PluginThemeOption) => {
      rememberPluginThemeHost(option);
      void updateSettings({
        theme: PLUGIN_THEME_PREFERENCE,
        pluginThemeId: option.id,
      });
    },
    [updateSettings],
  );
  const painted = pluginTheme !== null;
  const value = useMemo(
    () => ({ options, selected, painted, select }),
    [options, selected, painted, select],
  );

  // The first settings load changes appearance keys. Mount screens only after applying it
  // so startup does not destroy and recreate an already-visible workspace.
  if (!hasAppliedAppearance) return null;

  return (
    <ContributedThemesContext.Provider value={value}>
      <AppearanceSystemBars />
      {children}
    </ContributedThemesContext.Provider>
  );
}

export function useContributedThemes(): ContributedThemes {
  const themes = useContext(ContributedThemesContext);
  if (themes === null) throw new Error("useContributedThemes requires AppearanceProvider");
  return themes;
}
