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
import {
  rememberPluginThemeHost,
  usePluginThemeCatalog,
  type PluginThemeOption,
} from "@/plugins/themes";
import { useSavedThemeStandIn } from "@/plugins/themes/saved-theme";
import {
  PLUGIN_THEME_NAMES,
  PLUGIN_THEME_PREFERENCE,
  THEME_TO_UNISTYLES,
  type Theme,
} from "@/styles/theme";
import { applyAppearance } from "./apply";
import { AppearanceSystemBars } from "./system-bars";

interface ContributedThemes {
  options: PluginThemeOption[];
  selected: PluginThemeOption | null;
  /** A plugin theme is painted: the selected one, or the saved one while its host loads. */
  isPluginThemePainted: boolean;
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
  const pluginThemeId = settings.theme === PLUGIN_THEME_PREFERENCE ? settings.pluginThemeId : null;
  const { state: standInState, save: saveTheme } = useSavedThemeStandIn(pluginThemeId);
  const standInTheme = standInState.status === "ready" ? standInState.theme : null;
  const pluginTheme = selected?.theme ?? standInTheme;
  useEffect(() => {
    if (selected) saveTheme(selected);
  }, [saveTheme, selected]);
  const loading = isLoading || standInState.status === "loading";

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
      contentLineHeight: settings.contentLineHeight,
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
    settings.contentLineHeight,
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
  const isPluginThemePainted = pluginTheme !== null;
  const value = useMemo(
    () => ({ options, selected, isPluginThemePainted, select }),
    [options, selected, isPluginThemePainted, select],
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
