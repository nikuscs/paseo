import {
  buttonPageId,
  type ResolvedPluginButtonBehavior as PluginButtonBehavior,
  type ResolvedPluginButtonMenuEntry as PluginButtonMenuEntry,
} from "./validation";
import type {
  PluginButtonContext,
  PluginButtonIcon,
  PluginButtonTarget,
  PluginChangesMenuItemContext,
  PluginHostProps,
} from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Pressable,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import AlertCircle from "lucide-react-native/icons/circle-alert";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import MoreHorizontal from "lucide-react-native/icons/ellipsis";
import { useTranslation } from "react-i18next";
import {
  MenuRoot,
  MenuTrigger,
  MenuItem,
  MenuSeparator,
  MenuSubTrigger,
  useMenuContext,
  useMenuTrigger,
  type MenuPageDefinition,
} from "@/components/ui/menu";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  controlSizingForLayout,
  HEADER_CONTROL_HEIGHT,
  iconSizeFor,
} from "@/components/ui/control-geometry";
import { SidebarFooterIconHighlight } from "@/components/sidebar/sidebar-footer-icon-highlight";
import {
  iconButtonChromeStyle,
  type IconButtonChromeState,
} from "@/components/ui/icon-button-chrome";
import { Pill, PILL_ICON_SIZE, type PillProps } from "@/components/ui/pill";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useToast } from "@/contexts/toast-context";
import { useHosts } from "@/runtime/host-runtime";
import { density } from "@/styles/density";
import type { Theme } from "@/styles/theme";
import { createPluginClientStateSource } from "../client-state/source";
import { pluginIconComponent } from "../icons";
import {
  PluginEnvironmentProvider,
  PluginPopoverContent,
  PluginPopoverSurface,
  type PluginEnvironment,
} from "../popover";
import { SurfaceErrorBoundary } from "../surface-error-boundary";
import { toPluginTheme } from "../theme";
import {
  buttonMatches,
  type PluginButtonRegistry,
  type RegisteredChangesMenuItem,
  type RegisteredPluginButton,
  type RegisteredSidebarFooterIcon,
} from "./model";
import {
  pluginButtonStore,
  pluginChangesMenuItemStore,
  pluginSidebarFooterIconStore,
} from "./store";
import type { PluginChangesMenuTarget } from "./changes";
import { resolvePluginPlatform } from "../platform";

interface ButtonView<Context extends PluginButtonTarget> {
  entry: RegisteredPluginButton<Context>;
  store: PluginButtonRegistry<Context>;
  /** What the button's components and actions receive: the entry's, or the live one a menu passes. */
  context: Context;
  props: PluginHostProps & Context;
  environment: PluginEnvironment;
  toast: ReturnType<typeof useToast>;
}

const ROOT_PATH: readonly string[] = [];

const pluginThemeMapping = (theme: Theme) => ({ theme: toPluginTheme(theme) });
const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const errorIconMapping = (theme: Theme) => ({ color: theme.colors.statusDanger });
const ThemedMoreIcon = withUnistyles(MoreHorizontal);
const ThemedErrorIcon = withUnistyles(AlertCircle);

/**
 * The plugin theme for the buttons below it. A provider rather than `withUnistyles` on each button
 * component: those components are generic over their context, which a wrapper would erase. Render
 * it inside each menu row and page, since native sheets teleport their children.
 */
const PluginThemeContext = createContext<PluginTheme | null>(null);

function PluginThemeProvider({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  return <PluginThemeContext.Provider value={theme}>{children}</PluginThemeContext.Provider>;
}

const ThemedPluginThemeProvider = withUnistyles(PluginThemeProvider);

function WithPluginTheme({ children }: { children: ReactNode }) {
  return (
    <ThemedPluginThemeProvider uniProps={pluginThemeMapping}>{children}</ThemedPluginThemeProvider>
  );
}

function usePluginTheme(): PluginTheme {
  const theme = useContext(PluginThemeContext);
  if (!theme) throw new Error("Plugin buttons render inside WithPluginTheme");
  return theme;
}

function headerButtonStyle(compact: boolean, state: IconButtonChromeState, disabled = false) {
  if (compact) return iconButtonChromeStyle({ size: "large", state, disabled });
  return [
    styles.headerButton,
    styles.button,
    (state.hovered || state.pressed || state.open) && styles.active,
    disabled && styles.disabled,
  ];
}

function ButtonEnvironment<Context extends PluginButtonTarget>({
  view,
  children,
}: {
  view: ButtonView<Context>;
  children: ReactNode;
}) {
  return (
    <PluginEnvironmentProvider environment={view.environment}>{children}</PluginEnvironmentProvider>
  );
}

function buttonIconSize(placement: RegisteredPluginButton["placement"], compact: boolean): number {
  if (placement === "composer" || placement === "changes-menu") return 14;
  // Sized like the footer's own icons, which take their touch size on compact layouts.
  if (placement === "sidebar-footer") return iconSizeFor("md")[controlSizingForLayout(compact)];
  return 16;
}

function ButtonIcon<Context extends PluginButtonTarget>({
  view,
  icon,
  emphasized = false,
}: {
  view: ButtonView<Context>;
  icon: PluginButtonIcon<Context>;
  emphasized?: boolean;
}) {
  const { colors } = view.props.theme;
  const color = emphasized ? colors.foreground : colors.foregroundMuted;
  const size = buttonIconSize(view.entry.placement, view.props.layout.compact);
  const Icon = pluginIconComponent(icon);
  return (
    <View
      style={styles.iconBox(size)}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* The key shares a prop with React's attributes: a generic spread alone fails TypeScript's
          weak type check. */}
      <Icon key={view.entry.key} {...view.props} size={size} color={color} />
    </View>
  );
}

function ButtonGlyph<Context extends PluginButtonTarget>({
  view,
  icon,
  size,
}: {
  view: ButtonView<Context>;
  icon: PluginButtonIcon<Context>;
  size: number;
}) {
  const Icon = pluginIconComponent(icon);
  return (
    <Icon
      key={view.entry.key}
      {...view.props}
      size={size}
      color={view.props.theme.colors.foregroundMuted}
    />
  );
}

/** A composer pill that opens its button's menu or popover above it. */
function ComposerMenuPill({ ref, onPress, disabled, accessibilityState, ...props }: PillProps) {
  const trigger = useMenuTrigger({ ref, disabled: Boolean(disabled) });
  const { onPress: toggle } = trigger;
  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      onPress?.(event);
      toggle();
    },
    [onPress, toggle],
  );
  const state = useMemo(
    () => ({ ...accessibilityState, expanded: trigger.open }),
    [accessibilityState, trigger.open],
  );
  return (
    <Pill
      {...props}
      {...trigger.webProps}
      ref={trigger.ref}
      disabled={disabled}
      accessibilityState={state}
      onPress={handlePress}
    />
  );
}

function pressButton<Context extends PluginButtonTarget>(
  view: ButtonView<Context>,
  path: readonly string[],
) {
  void view.store.run(view.entry.key, path, view.context).catch((error: unknown) => {
    view.toast.error(error instanceof Error ? error.message : String(error));
  });
}

function visibleMenuItems<Context extends PluginButtonTarget>(
  items: readonly PluginButtonMenuEntry<Context>[],
): readonly PluginButtonMenuEntry<Context>[] {
  const visible: PluginButtonMenuEntry<Context>[] = [];
  for (const item of items) {
    if (item.kind === "item" && item.visible === false) continue;
    if (item.kind === "separator" && (visible.length === 0 || visible.at(-1)?.kind === "separator"))
      continue;
    visible.push(item);
  }
  if (visible.at(-1)?.kind === "separator") visible.pop();
  return visible;
}

function ButtonMenuItem<Context extends PluginButtonTarget>({
  view,
  title,
  icon,
  behavior,
  disabled,
  path,
  pageId,
  testID,
}: {
  view: ButtonView<Context>;
  title: string;
  icon?: PluginButtonIcon<Context>;
  behavior: PluginButtonBehavior<Context>;
  disabled: boolean;
  path: readonly string[];
  pageId: string;
  testID?: string;
}) {
  const select = useCallback(() => pressButton(view, path), [view, path]);
  const leading = useMemo(
    () => (icon ? <ButtonIcon view={view} icon={icon} /> : null),
    [icon, view],
  );
  if (behavior.kind !== "action") {
    return (
      <MenuSubTrigger id={pageId} leading={leading} disabled={disabled} testID={testID}>
        {title}
      </MenuSubTrigger>
    );
  }
  return (
    <MenuItem onSelect={select} leading={leading} disabled={disabled} testID={testID}>
      {title}
    </MenuItem>
  );
}

function ButtonBody<Context extends PluginButtonTarget>({
  view,
  behavior,
  path,
}: {
  view: ButtonView<Context>;
  behavior: PluginButtonBehavior<Context>;
  path: readonly string[];
}) {
  const menu = useMenuContext("PluginButton");
  const close = useCallback(() => menu.setOpen(false), [menu]);
  if (behavior.kind === "popover") {
    const Content = behavior.Content;
    return (
      <PluginPopoverContent>
        {/* Keyed for the same weak type check as ButtonIcon. */}
        <Content key={view.entry.key} {...view.props} close={close} />
      </PluginPopoverContent>
    );
  }
  if (behavior.kind !== "menu") return null;
  return visibleMenuItems(behavior.items).map((item) => {
    if (item.kind === "separator") return <MenuSeparator key={item.id} />;
    const itemPath = [...path, item.id];
    return (
      <ButtonMenuItem
        key={item.id}
        view={view}
        title={item.title}
        icon={item.icon}
        behavior={item.behavior}
        disabled={view.entry.pending || view.entry.button.disabled || item.disabled === true}
        path={itemPath}
        pageId={buttonPageId(view.entry.key, itemPath)}
      />
    );
  });
}

function ButtonSurfaceBody<Context extends PluginButtonTarget>({
  view,
  behavior,
  path,
}: {
  view: ButtonView<Context>;
  behavior: PluginButtonBehavior<Context>;
  path: readonly string[];
}) {
  return (
    <SurfaceErrorBoundary installation={view.entry.installation} Surface={behavior}>
      <ButtonEnvironment view={view}>
        <ButtonBody view={view} behavior={behavior} path={path} />
      </ButtonEnvironment>
    </SurfaceErrorBoundary>
  );
}

type RenderButtonPage<Context extends PluginButtonTarget> = (
  behavior: PluginButtonBehavior<Context>,
  path: readonly string[],
) => ReactNode;

/** A page for every menu and popover item below `behavior`, depth first. */
function buttonPages<Context extends PluginButtonTarget>(
  key: number,
  behavior: PluginButtonBehavior<Context>,
  path: readonly string[],
  render: RenderButtonPage<Context>,
): MenuPageDefinition[] {
  if (behavior.kind !== "menu") return [];
  return behavior.items.flatMap((item) => {
    if (item.kind === "separator" || item.visible === false || item.behavior.kind === "action")
      return [];
    const itemPath = [...path, item.id];
    return [
      {
        id: buttonPageId(key, itemPath),
        title: item.title,
        hoverIntent: item.behavior.kind === "menu",
        scrollable: item.behavior.kind === "menu",
        content: render(item.behavior, itemPath),
      },
      ...buttonPages(key, item.behavior, itemPath, render),
    ];
  });
}

interface SurfacePlacement {
  side: "top" | "bottom";
  align: "start" | "end";
  offset: number;
}

/** Headers open their surface below; the composer and the sidebar footer sit low and open above. */
const SURFACE_PLACEMENTS: Record<RegisteredPluginButton["placement"], SurfacePlacement> = {
  header: { side: "bottom", align: "end", offset: 4 },
  composer: { side: "top", align: "start", offset: 12 },
  "sidebar-footer": { side: "top", align: "start", offset: 8 },
  // Drawn only as rows of the Changes menu, never as a control of its own.
  "changes-menu": { side: "bottom", align: "end", offset: 4 },
};

function ButtonControl<Context extends PluginButtonTarget>({
  view,
  testID,
}: {
  view: ButtonView<Context>;
  testID?: string;
}) {
  const { entry, props } = view;
  const { button } = entry;
  const composer = entry.placement === "composer";
  const footer = entry.placement === "sidebar-footer";
  const disabled = button.disabled || entry.pending;
  const expanded = button.behavior.kind !== "action";
  // A chevron marks a button that opens something. Composer pills keep their label on compact and
  // open their surface above, so theirs points up and shows at every width; compact headers drop
  // the label and the chevron with it. Footer icons sit in a row of bare glyphs and show neither.
  const chevron = expanded && !footer && (composer || !props.layout.compact);
  const Chevron = composer ? ChevronUp : ChevronDown;
  let label = button.label;
  if (composer) label = button.label ?? button.title;
  else if (footer || props.layout.compact) label = undefined;
  const press = useCallback(() => pressButton(view, []), [view]);
  const setOpen = useCallback(
    (open: boolean) => view.store.setOpen(entry.key, open),
    [view.store, entry.key],
  );
  const buttonStyle = useCallback(
    ({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => {
      if (footer) return [styles.footerButton, disabled && styles.disabled];
      return headerButtonStyle(
        props.layout.compact,
        { hovered, pressed, open: entry.open },
        disabled,
      );
    },
    [disabled, entry.open, footer, props.layout.compact],
  );
  const renderContents = ({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => (
    <>
      {footer ? <SidebarFooterIconHighlight visible={pressed || entry.open} /> : null}
      {entry.pending ? (
        <View style={styles.iconBox(buttonIconSize(entry.placement, props.layout.compact))}>
          <LoadingSpinner size={14} color={props.theme.colors.foregroundMuted} />
        </View>
      ) : (
        <ButtonIcon
          view={view}
          icon={button.icon}
          emphasized={footer && hovered === true && !disabled}
        />
      )}
      {label ? (
        <Text numberOfLines={1} style={styles.label}>
          {label}
        </Text>
      ) : null}
      {chevron ? (
        <View testID="plugin-button-chevron">
          <Chevron size={12} color={props.theme.colors.foregroundMuted} />
        </View>
      ) : null}
    </>
  );
  const accessibilityState = useMemo(
    () => ({ busy: entry.pending, disabled }),
    [entry.pending, disabled],
  );
  const mutedColor = props.theme.colors.foregroundMuted;
  const pillIcon = useMemo(
    () =>
      entry.pending ? (
        <LoadingSpinner size={PILL_ICON_SIZE} color={mutedColor} />
      ) : (
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <ButtonGlyph view={view} icon={button.icon} size={PILL_ICON_SIZE} />
        </View>
      ),
    [button.icon, entry.pending, mutedColor, view],
  );
  const pillChevron = useMemo(
    () =>
      chevron ? (
        <View testID="plugin-button-chevron">
          <Chevron size={12} color={mutedColor} />
        </View>
      ) : undefined,
    [Chevron, chevron, mutedColor],
  );
  let trigger: ReactElement;
  if (composer) {
    const pillProps: PillProps = {
      accessibilityRole: "button",
      accessibilityLabel: button.title,
      accessibilityState,
      disabled,
      raised: entry.open,
      icon: pillIcon,
      label,
      trailing: pillChevron,
      style: styles.composerPill,
      testID,
    };
    trigger = expanded ? (
      <ComposerMenuPill {...pillProps} />
    ) : (
      <Pill {...pillProps} onPress={press} />
    );
  } else {
    trigger = expanded ? (
      <MenuTrigger
        accessibilityRole="button"
        accessibilityLabel={button.title}
        accessibilityState={accessibilityState}
        disabled={disabled}
        style={buttonStyle}
        testID={testID}
      >
        {renderContents}
      </MenuTrigger>
    ) : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={button.title}
        accessibilityState={accessibilityState}
        disabled={disabled}
        onPress={press}
        style={buttonStyle}
        testID={testID}
      >
        {renderContents}
      </Pressable>
    );
  }
  const pages = useMemo(
    () =>
      buttonPages(entry.key, button.behavior, ROOT_PATH, (behavior, path) => (
        <ButtonSurfaceBody view={view} behavior={behavior} path={path} />
      )),
    [view, entry.key, button.behavior],
  );
  const surfacePlacement = SURFACE_PLACEMENTS[entry.placement];
  return (
    <MenuRoot compactMode="sheet" open={entry.open} onOpenChange={setOpen}>
      <Tooltip enabledOnMobile={false} delayDuration={footer ? 300 : undefined}>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        <TooltipContent side={footer ? "top" : undefined} offset={footer ? 8 : undefined}>
          <Text style={styles.tooltipLabel}>{button.title}</Text>
        </TooltipContent>
      </Tooltip>
      {expanded ? (
        <PluginPopoverSurface
          sheetTitle={button.title}
          side={surfacePlacement.side}
          align={surfacePlacement.align}
          offset={surfacePlacement.offset}
          scrollable={button.behavior.kind === "menu"}
          pages={pages}
        >
          <ButtonSurfaceBody view={view} behavior={button.behavior} path={ROOT_PATH} />
        </PluginPopoverSurface>
      ) : null}
    </MenuRoot>
  );
}

function BrokenButton({
  title,
  error,
  compact,
}: {
  title: string;
  error: string;
  compact: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        accessibilityRole="button"
        accessibilityLabel={title}
        disabled
        style={headerButtonStyle(compact, {}, true)}
      >
        <ThemedErrorIcon size={16} uniProps={errorIconMapping} />
      </TooltipTrigger>
      <TooltipContent>
        <Text style={styles.tooltipLabel}>{error}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

function createButtonView<Context extends PluginButtonTarget>({
  entry,
  store,
  toast,
  compact,
  hostLabel,
  theme,
  context = entry.context,
}: {
  entry: RegisteredPluginButton<Context>;
  store: PluginButtonRegistry<Context>;
  context?: Context;
  toast: ReturnType<typeof useToast>;
  compact: boolean;
  hostLabel: string;
  theme: PluginTheme;
}): ButtonView<Context> {
  return {
    entry,
    store,
    context,
    toast,
    environment: {
      installation: entry.installation,
      toast,
      state: createPluginClientStateSource(entry.installation.serverId),
    },
    props: {
      ...context,
      theme,
      host: { id: entry.installation.serverId, label: hostLabel },
      layout: { compact, platform: resolvePluginPlatform() },
    },
  };
}

function useHostLabel(serverId: string): string {
  const hosts = useHosts();
  return hosts.find((host) => host.serverId === serverId)?.label ?? serverId;
}

/**
 * A button drawn as its own control. Each resolves its own installation's runtime, so buttons from
 * several hosts can share a row.
 */
function PluginButtonHost<Context extends PluginButtonTarget>({
  entry,
  store,
  compact,
  testID,
}: {
  entry: RegisteredPluginButton<Context>;
  store: PluginButtonRegistry<Context>;
  compact: boolean;
  testID?: string;
}) {
  const theme = usePluginTheme();
  const toast = useToast();
  const hostLabel = useHostLabel(entry.installation.serverId);
  const view = useMemo(
    () => createButtonView({ entry, store, toast, compact, hostLabel, theme }),
    [entry, store, toast, compact, hostLabel, theme],
  );
  const renderError = useCallback(
    (error: string) => <BrokenButton title={entry.button.title} error={error} compact={compact} />,
    [entry.button.title, compact],
  );
  return (
    <SurfaceErrorBoundary
      installation={entry.installation}
      Surface={entry.button.icon}
      renderError={renderError}
    >
      <ButtonEnvironment view={view}>
        <ButtonControl view={view} testID={testID} />
      </ButtonEnvironment>
    </SurfaceErrorBoundary>
  );
}

/**
 * Each row and page of a shared menu resolves its own installation's runtime: one menu can hold
 * buttons from several plugins, and none of them may run through another's host client.
 */
function useMenuButtonView<Context extends PluginButtonTarget>(
  entry: RegisteredPluginButton<Context>,
  store: PluginButtonRegistry<Context>,
  context: Context | undefined,
): ButtonView<Context> {
  const theme = usePluginTheme();
  const toast = useToast();
  const compact = useIsCompactFormFactor();
  const hostLabel = useHostLabel(entry.installation.serverId);
  return useMemo(
    () => createButtonView({ entry, store, context, toast, compact, hostLabel, theme }),
    [entry, store, context, toast, compact, hostLabel, theme],
  );
}

function MenuButtonRow<Context extends PluginButtonTarget>({
  entry,
  store,
  context,
  testID,
}: {
  entry: RegisteredPluginButton<Context>;
  store: PluginButtonRegistry<Context>;
  context: Context | undefined;
  testID?: string;
}) {
  const view = useMenuButtonView(entry, store, context);
  const { button } = entry;
  return (
    <SurfaceErrorBoundary installation={entry.installation} Surface={button.icon}>
      <ButtonEnvironment view={view}>
        <ButtonMenuItem
          view={view}
          title={button.title}
          icon={button.icon}
          behavior={button.behavior}
          disabled={button.disabled || entry.pending}
          path={ROOT_PATH}
          pageId={buttonPageId(entry.key, ROOT_PATH)}
          testID={testID}
        />
      </ButtonEnvironment>
    </SurfaceErrorBoundary>
  );
}

function MenuButtonPage<Context extends PluginButtonTarget>({
  entry,
  store,
  context,
  behavior,
  path,
}: {
  entry: RegisteredPluginButton<Context>;
  store: PluginButtonRegistry<Context>;
  context: Context | undefined;
  behavior: PluginButtonBehavior<Context>;
  path: readonly string[];
}) {
  const view = useMenuButtonView(entry, store, context);
  return <ButtonSurfaceBody view={view} behavior={behavior} path={path} />;
}

export interface PluginButtonsMenu {
  /** One row per button, in the order given. Render them on the menu's root page. */
  rows: ReactElement[];
  /** The pages those rows lead to. Pass them to the menu's surface. */
  pages: MenuPageDefinition[];
}

function buttonsMenu<Context extends PluginButtonTarget>(
  entries: readonly RegisteredPluginButton<Context>[],
  store: PluginButtonRegistry<Context>,
  options: {
    rowTestID?: (entry: RegisteredPluginButton<Context>) => string;
    /** Replaces each entry's own context, for a placement whose context changes while it is open. */
    context?: Context;
  } = {},
): PluginButtonsMenu {
  const { rowTestID, context } = options;
  const rows = entries.map((entry) => (
    <WithPluginTheme key={entry.key}>
      <MenuButtonRow entry={entry} store={store} context={context} testID={rowTestID?.(entry)} />
    </WithPluginTheme>
  ));
  const pages = entries.flatMap((entry): MenuPageDefinition[] => {
    const { behavior } = entry.button;
    if (behavior.kind === "action") return [];
    const render: RenderButtonPage<Context> = (pageBehavior, path) => (
      <WithPluginTheme>
        <MenuButtonPage
          entry={entry}
          store={store}
          context={context}
          behavior={pageBehavior}
          path={path}
        />
      </WithPluginTheme>
    );
    return [
      {
        id: buttonPageId(entry.key, ROOT_PATH),
        title: entry.button.title,
        hoverIntent: false,
        scrollable: behavior.kind === "menu",
        content: render(behavior, ROOT_PATH),
      },
      ...buttonPages(entry.key, behavior, ROOT_PATH, render),
    ];
  });
  return { rows, pages };
}

function OverflowSurface({
  entries,
}: {
  entries: readonly RegisteredPluginButton<PluginButtonContext>[];
}) {
  const { t } = useTranslation();
  const menu = useMemo(() => buttonsMenu(entries, pluginButtonStore), [entries]);
  return (
    <PluginPopoverSurface
      sheetTitle={t("workspace.git.actions.moreActions")}
      align="end"
      scrollable
      pages={menu.pages}
    >
      {menu.rows}
    </PluginPopoverSurface>
  );
}

function useButtons(serverId: string, workspaceId: string, agentId: string | null) {
  const entries = useSyncExternalStore(
    pluginButtonStore.subscribe,
    pluginButtonStore.getSnapshot,
    pluginButtonStore.getSnapshot,
  );
  return useMemo(
    () => entries.filter((entry) => buttonMatches(entry, serverId, workspaceId, agentId)),
    [entries, serverId, workspaceId, agentId],
  );
}

export function PluginComposerPills({
  serverId,
  workspaceId,
  agentId,
  compact,
}: {
  serverId: string;
  workspaceId: string;
  agentId: string;
  compact: boolean;
}) {
  const entries = useButtons(serverId, workspaceId, agentId);
  return entries.map((entry) => (
    <WithPluginTheme key={entry.key}>
      <PluginButtonHost entry={entry} store={pluginButtonStore} compact={compact} />
    </WithPluginTheme>
  ));
}

/**
 * A workspace's header buttons as rows and pages of a host menu. Compact headers have no room for
 * the buttons themselves, so the workspace menu carries them instead.
 */
export function usePluginWorkspaceMenu(serverId: string, workspaceId: string): PluginButtonsMenu {
  const entries = useButtons(serverId, workspaceId, null);
  return useMemo(() => buttonsMenu(entries, pluginButtonStore), [entries]);
}

export function PluginHeaderButtons({
  serverId,
  workspaceId,
}: {
  serverId: string;
  workspaceId: string;
}) {
  const entries = useButtons(serverId, workspaceId, null);
  const compact = useIsCompactFormFactor();
  const { width } = useWindowDimensions();
  const { t } = useTranslation();
  const limit = compact || width < 1100 ? 1 : 3;
  const visible = entries.slice(0, limit);
  const overflow = entries.slice(limit);
  const overflowStyle = useCallback(
    (state: IconButtonChromeState) => headerButtonStyle(compact, state),
    [compact],
  );
  if (entries.length === 0) return null;
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={t("workspace.header.actions.workspaceActions")}
      style={[
        styles.headerButtons,
        compact ? styles.headerButtonsCompact : styles.headerButtonsWide,
      ]}
    >
      {visible.map((entry) => (
        <WithPluginTheme key={entry.key}>
          <PluginButtonHost entry={entry} store={pluginButtonStore} compact={compact} />
        </WithPluginTheme>
      ))}
      {overflow.length > 0 ? (
        <MenuRoot compactMode="sheet">
          <MenuTrigger
            accessibilityRole="button"
            accessibilityLabel={t("workspace.git.actions.moreActions")}
            style={overflowStyle}
          >
            <ThemedMoreIcon size={16} uniProps={mutedIconMapping} />
          </MenuTrigger>
          <OverflowSurface entries={overflow} />
        </MenuRoot>
      ) : null}
    </View>
  );
}

/** A plugin icon's test ID in the footer row, and on its row in the footer's overflow menu. */
function sidebarFooterIconTestID(entry: RegisteredSidebarFooterIcon): string {
  return `plugin-sidebar-footer-icon-${entry.installation.id}-${entry.id}`;
}

/** A plugin icon in the sidebar footer's bottom row. */
export function PluginSidebarFooterIconButton({ entry }: { entry: RegisteredSidebarFooterIcon }) {
  const compact = useIsCompactFormFactor();
  return (
    <WithPluginTheme>
      <PluginButtonHost
        entry={entry}
        store={pluginSidebarFooterIconStore}
        compact={compact}
        testID={sidebarFooterIconTestID(entry)}
      />
    </WithPluginTheme>
  );
}

/** Plugin footer icons as rows and pages of the footer's overflow menu, in the order given. */
export function usePluginSidebarFooterMenu(
  entries: readonly RegisteredSidebarFooterIcon[],
): PluginButtonsMenu {
  return useMemo(
    () =>
      buttonsMenu(entries, pluginSidebarFooterIconStore, { rowTestID: sidebarFooterIconTestID }),
    [entries],
  );
}

const NO_CHANGES_MENU_ITEMS: readonly RegisteredChangesMenuItem[] = [];
const EMPTY_PLUGIN_MENU: PluginButtonsMenu = { rows: [], pages: [] };

/**
 * Plugin rows and pages for the Changes pane's options menu. Only plugins of the workspace's own
 * host contribute, like header buttons. Pass null while the pane has no comparison to describe.
 */
export function usePluginChangesMenu(target: PluginChangesMenuTarget | null): PluginButtonsMenu {
  const registered = useSyncExternalStore(
    pluginChangesMenuItemStore.subscribe,
    pluginChangesMenuItemStore.getSnapshot,
    pluginChangesMenuItemStore.getSnapshot,
  );
  const serverId = target?.serverId;
  const context: PluginChangesMenuItemContext | undefined = target?.context;
  const entries = useMemo(
    () =>
      serverId === undefined
        ? NO_CHANGES_MENU_ITEMS
        : registered.filter(
            (entry) => entry.installation.serverId === serverId && entry.button.visible,
          ),
    [registered, serverId],
  );
  return useMemo(
    () =>
      context && entries.length > 0
        ? buttonsMenu(entries, pluginChangesMenuItemStore, { context })
        : EMPTY_PLUGIN_MENU,
    [entries, context],
  );
}

const styles = StyleSheet.create((theme) => ({
  headerButtons: {
    flexDirection: "row",
    alignItems: "center",
  },
  headerButtonsCompact: {
    gap: theme.spacing[1],
  },
  headerButtonsWide: {
    gap: theme.spacing[2],
  },
  headerButton: {
    height: HEADER_CONTROL_HEIGHT,
    minWidth: HEADER_CONTROL_HEIGHT,
    paddingHorizontal: theme.spacing[2],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[1],
    borderRadius: theme.borderRadius.md,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.borderAccent,
  },
  // Matches the footer's own icon buttons: a square target with a round highlight layer inside.
  footerButton: {
    width: density.iconButton,
    height: density.iconButton,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[1],
  },
  button: { flexShrink: 1, minWidth: 0, maxWidth: 160 },
  active: { backgroundColor: theme.colors.surface2 },
  disabled: { opacity: theme.opacity[50] },
  tooltipLabel: { fontSize: theme.fontSize.sm, color: theme.colors.foreground },
  composerPill: { maxWidth: 160 },
  label: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted, flexShrink: 1 },
  iconBox: (size: number) => ({
    width: size,
    height: size,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    overflow: "hidden",
  }),
}));
