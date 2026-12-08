import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { AutocompleteOption, AutocompleteStatus } from "@/components/ui/autocomplete";
import { findHighlightRanges } from "@/components/ui/highlighted-text-segments";
import { useAgentProfiles } from "@/agent-profiles";
import {
  buildAgentMentionOptions,
  renderCustomMentionIcon,
  type AgentMentionOption,
} from "@/composer/mention-ui";
import {
  type ComposerBadgeSpec,
  type ComposerTextRange,
  applyTriggerMentionReplacement,
  buildProfileAndModelEntries,
  buildSkillMentionEntries,
  buildAgentMentionEntries,
  filterAndRankAgentMentionEntries,
  findActiveAgentMention,
  opensProjectWorkspaces,
  type AgentMentionEntry,
  type TriggerMentionRange,
} from "@/composer/mentions";
import {
  useAutocompleteCommands,
  type AgentSlashCommand,
  type DraftCommandConfig,
  type DraftCommandTarget,
} from "@/agent-commands";
import { orderAutocompleteOptions } from "@/components/ui/autocomplete-utils";
import { useAutocomplete } from "./use-autocomplete";
import { useSessionStore } from "@/stores/session-store";
import { decayedPickScores, useCommandPickCountStore } from "@/stores/command-pick-count-store";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { usePluginMentions } from "@/plugins/mentions";
import { mentionIconToBadgeIcon } from "@/plugins/mentions/icon";
import type { PluginMentionDecoration, PluginMentionTarget } from "@getpaseo/plugin/client";
import { pluginDisplayName, usePluginList } from "@/plugins/plugin-list";
import { resolveProviderLabel } from "@/utils/provider-definitions";
import { CLIENT_SLASH_COMMANDS, type ClientSlashCommand } from "@/client-slash-commands";
import type { PluginClientSlashCommand } from "@/plugins/client-slash-commands";
import { mergeSlashCommandSources } from "@/plugins/client-slash-commands/model";
import {
  applySlashCommandReplacement,
  filterAndRankCommandAutocompleteEntries,
  filterInlineSkillCommandEntries,
  findActiveSlashCommand,
  type SlashCommandRange,
} from "@/utils/agent-command-autocomplete";
import {
  applyFileMentionReplacement,
  findActiveFileMention,
  formatFileBadgeLabel,
  formatQuotedFileMentionPath,
  type FileMentionRange,
} from "@/utils/file-mention-autocomplete";

interface UseAgentAutocompleteInput {
  userInput: string;
  cursorIndex: number;
  /** `selection` places the cursor; without it the cursor goes to the end. */
  setUserInput: (nextValue: string, selection?: { start: number; end: number }) => void;
  serverId: string;
  agentId: string;
  draft?: DraftCommandTarget;
  onAutocompleteApplied?: () => void;
  insertBadge?: (
    range: ComposerTextRange,
    badge: ComposerBadgeSpec,
    appendSpace?: boolean,
  ) => boolean;
  getBadgeRanges?: () => readonly ComposerTextRange[];
  onClientSlashCommand?: (command: ClientSlashCommand) => void;
  canExecuteClientSlashCommand?: boolean;
  pluginClientSlashCommands?: readonly PluginClientSlashCommand[];
}

interface AgentAutocompleteKeyPressEvent {
  key: string;
  preventDefault: () => void;
  input: AgentAutocompleteInputSnapshot;
}

interface AgentAutocompleteInputSnapshot {
  text: string;
  selection: { start: number; end: number };
}

type AgentAutocompleteOption =
  | (AutocompleteOption & { type: "client_command"; command: ClientSlashCommand })
  | (AutocompleteOption & {
      type: "plugin_command";
      command: PluginClientSlashCommand;
    })
  | (AutocompleteOption & { type: "provider_command" })
  | (AutocompleteOption & {
      type: "workspace_entry";
      entryPath: string;
      mention: FileMentionRange;
    })
  | AgentMentionOption;

interface AgentAutocompleteResult {
  isVisible: boolean;
  options: AutocompleteOption[];
  selectedIndex: number;
  /** Shown in place of options; set exactly when `options` is empty. */
  status: AutocompleteStatus | null;
  onSelectOption: (option: AutocompleteOption, input?: AgentAutocompleteInputSnapshot) => void;
  onKeyPress: (event: AgentAutocompleteKeyPressEvent) => boolean;
}

interface AgentAutocompleteSnapshot {
  text: string;
  slashCommand: SlashCommandRange | null;
  fileMention: FileMentionRange | null;
  agentMention: TriggerMentionRange | null;
}

function excludeOccupiedRange<TRange extends ComposerTextRange>(
  range: TRange | null,
  occupied: readonly ComposerTextRange[],
): TRange | null {
  if (!range || occupied.length === 0) return range;
  return occupied.some((item) => range.start < item.end && range.end > item.start) ? null : range;
}

function resolveAgentAutocompleteSnapshot(input: {
  input?: AgentAutocompleteInputSnapshot;
  userInput: string;
  cursorIndex: number;
  activeSlashCommand: SlashCommandRange | null;
  activeFileMention: FileMentionRange | null;
  activeAgentMention: TriggerMentionRange | null;
  occupiedRanges: readonly ComposerTextRange[];
}): AgentAutocompleteSnapshot {
  if (!input.input) {
    return {
      text: input.userInput,
      slashCommand: input.activeSlashCommand,
      fileMention: input.activeFileMention,
      agentMention: input.activeAgentMention,
    };
  }

  const text = input.input.text;
  const cursorIndex = input.input.selection.start;
  return {
    text,
    ...resolveActiveTriggers({ text, cursorIndex, occupiedRanges: input.occupiedRanges }),
  };
}

function isSameSlashCommand(a: SlashCommandRange | null, b: SlashCommandRange | null): boolean {
  return a?.start === b?.start && a?.query === b?.query;
}

interface DirectorySuggestionEntry {
  path: string;
  kind: "file" | "directory";
}

type AvailableCommand =
  | { source: "client"; command: ClientSlashCommand }
  | { source: "plugin"; command: PluginClientSlashCommand }
  | {
      source: "provider";
      command: AgentSlashCommand & { aliases?: readonly string[] };
      decoration?: PluginMentionDecoration;
    };

function resolveDraftQueryConfig(draft?: DraftCommandTarget): DraftCommandConfig | undefined {
  if (draft?.status !== "ready") {
    return undefined;
  }

  const draftConfig = draft.config;
  const cwd = draftConfig.cwd.trim();
  const modeId = draftConfig.modeId?.trim() ?? "";
  const model = draftConfig.model?.trim() ?? "";
  const thinkingOptionId = draftConfig.thinkingOptionId?.trim() ?? "";
  const providerOptions = draftConfig.providerOptions;
  return {
    provider: draftConfig.provider,
    cwd,
    ...(modeId ? { modeId } : {}),
    ...(model ? { model } : {}),
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
    ...(providerOptions && Object.keys(providerOptions).length > 0 ? { providerOptions } : {}),
  };
}

function mapDirectorySuggestionsToEntries(payload: {
  entries?: Array<{ path: string; kind: string }>;
  directories?: string[];
}): DirectorySuggestionEntry[] {
  if (Array.isArray(payload.entries) && payload.entries.length > 0) {
    return payload.entries.flatMap((entry) => {
      if (
        !entry ||
        typeof entry.path !== "string" ||
        (entry.kind !== "file" && entry.kind !== "directory")
      ) {
        return [];
      }
      return [{ path: entry.path, kind: entry.kind }];
    });
  }

  return (payload.directories ?? []).map((path) => ({
    path,
    kind: "directory" as const,
  }));
}

const CLIENT_COMMAND_ICONS = {
  "archive-agent": "archive",
  "replace-agent-with-draft": "new-draft",
} as const satisfies Record<ClientSlashCommand["kind"], AutocompleteOption["icon"]>;

interface CommandOptionContext {
  query: string;
  pluginNames: ReadonlyMap<string, string>;
  t: TFunction;
}

function decorateProviderCommandEntry(
  entry: Extract<AvailableCommand, { source: "provider" }>,
  decorate: ((target: PluginMentionTarget) => PluginMentionDecoration) | undefined,
): Extract<AvailableCommand, { source: "provider" }> {
  if (!decorate) return entry;
  const { command } = entry;
  const decoration = decorate({
    kind: command.kind === "skill" ? "skill" : "command",
    id: command.name,
    label: command.name,
    description: command.description || undefined,
    text: `/${command.name}`,
  });
  const labelAlias = decoration.label?.trim();
  const extraAliases = [...(labelAlias ? [labelAlias] : []), ...(decoration.keywords ?? [])];
  return {
    source: "provider",
    decoration,
    command: extraAliases.length > 0 ? { ...command, aliases: extraAliases } : command,
  };
}

function mapCommandToOption(
  entry: AvailableCommand,
  context: CommandOptionContext,
): AgentAutocompleteOption {
  const command = entry.command;
  const base = {
    id: command.name,
    label: command.name,
    accessibilityLabel: `/${command.name}`,
    labelMatches: findHighlightRanges(context.query, command.name),
    argumentHint: command.argumentHint || undefined,
  };
  if (entry.source === "client") {
    return {
      ...base,
      type: "client_command",
      command: entry.command,
      icon: CLIENT_COMMAND_ICONS[entry.command.kind],
      description: context.t(entry.command.descriptionKey),
      tag: "Paseo",
    };
  }
  if (entry.source === "plugin") {
    return {
      ...base,
      type: "plugin_command",
      command: entry.command,
      icon: "plugin",
      description: entry.command.description,
      tag: context.pluginNames.get(entry.command.pluginId) ?? entry.command.pluginId,
    };
  }
  const isSkill = entry.command.kind === "skill";
  const decoration = entry.decoration;
  const displayLabel = decoration?.label?.trim() || entry.command.name;
  const customIcon = mentionIconToBadgeIcon(decoration?.icon);
  return {
    ...base,
    label: displayLabel,
    labelMatches: findHighlightRanges(context.query, displayLabel),
    type: "provider_command",
    icon: isSkill ? "skill" : "command",
    leading: customIcon ? renderCustomMentionIcon(customIcon) : undefined,
    description: decoration?.description ?? entry.command.description,
    tag: decoration?.tag ?? (isSkill ? context.t("agentAutocomplete.skillTag") : undefined),
    trailingText: decoration?.trailingText,
  };
}

type AutocompleteMode = "command" | "file" | "agent" | null;

interface BuildAutocompleteOptionsInput {
  mode: AutocompleteMode;
  commands: AgentSlashCommand[];
  pluginCommands: readonly PluginClientSlashCommand[];
  pluginNames: ReadonlyMap<string, string>;
  isDraftContext: boolean;
  commandFilterQuery: string;
  commandPickScores: Readonly<Record<string, number>>;
  decorateMention?: (target: PluginMentionTarget) => PluginMentionDecoration;
  activeSlashCommand: SlashCommandRange | null;
  activeFileMention: FileMentionRange | null;
  fileSuggestions: DirectorySuggestionEntry[];
  t: TFunction;
}

function buildAutocompleteOptions(input: BuildAutocompleteOptionsInput): AgentAutocompleteOption[] {
  if (input.mode === "command") {
    const providerCommands = input.commands.map((command) => ({
      source: "provider" as const,
      command,
    }));
    const rootCommands: AvailableCommand[] = mergeSlashCommandSources({
      builtIn: CLIENT_SLASH_COMMANDS,
      plugins: input.pluginCommands,
      provider: input.commands,
      onPluginCollision(command, winner) {
        console.warn(
          `[Plugins] Client slash command /${command.name} from ${command.pluginId} ignored; ${winner} command wins`,
        );
      },
    })
      .filter((entry) => !input.isDraftContext || entry.source !== "built-in")
      .map((entry): AvailableCommand => {
        if (entry.source === "built-in") return { source: "client", command: entry.command };
        return entry;
      });
    const availableCommands: AvailableCommand[] = (
      input.activeSlashCommand?.position === "inline"
        ? filterInlineSkillCommandEntries(providerCommands)
        : rootCommands
    ).map((entry) =>
      entry.source === "provider"
        ? decorateProviderCommandEntry(entry, input.decorateMention)
        : entry,
    );
    const matches = filterAndRankCommandAutocompleteEntries(
      availableCommands,
      input.commandFilterQuery,
      input.commandPickScores,
    );
    const context = {
      query: input.commandFilterQuery,
      pluginNames: input.pluginNames,
      t: input.t,
    };
    return orderAutocompleteOptions(matches).map((entry) => mapCommandToOption(entry, context));
  }

  const activeFileMention = input.activeFileMention;
  if (input.mode === "file" && activeFileMention) {
    const orderedEntries = orderAutocompleteOptions(input.fileSuggestions);
    return orderedEntries.map((entry) => ({
      type: "workspace_entry" as const,
      id: `${entry.kind}:${entry.path}`,
      label: entry.path,
      icon: entry.kind,
      entryPath: entry.path,
      mention: activeFileMention,
    }));
  }

  return [];
}

function resolveAutocompleteMode(args: {
  showFileAutocomplete: boolean;
  showAgentAutocomplete: boolean;
  showCommandAutocomplete: boolean;
}): AutocompleteMode {
  if (args.showFileAutocomplete) {
    return "file";
  }
  if (args.showAgentAutocomplete) {
    return "agent";
  }
  if (args.showCommandAutocomplete) {
    return "command";
  }
  return null;
}

function resolveAutocompleteIsVisible(args: {
  mode: AutocompleteMode;
  canLoadCommands: boolean;
  serverId: string;
  autocompleteCwd: string;
}): boolean {
  if (args.mode === "command") {
    return args.canLoadCommands;
  }
  if (args.mode === "file") {
    return Boolean(args.serverId) && args.autocompleteCwd.length > 0;
  }
  if (args.mode === "agent") {
    return Boolean(args.serverId);
  }
  return false;
}

function resolveCanLoadCommands(args: {
  serverId: string;
  agentId: string;
  isDraftContext: boolean;
}): boolean {
  if (!args.serverId) {
    return false;
  }
  return Boolean(args.agentId) || args.isDraftContext;
}

type CommandsState = "ready" | "loading" | "error";

function resolveCommandsState(input: {
  canListCommands: boolean;
  isLoading: boolean;
  isError: boolean;
}): CommandsState {
  if (!input.canListCommands) return "ready";
  if (input.isError) return "error";
  if (input.isLoading) return "loading";
  return "ready";
}

interface AutocompleteMenu {
  options: AgentAutocompleteOption[];
  status: AutocompleteStatus | null;
}

/**
 * One state for the open menu, so options and a loading or error row cannot both claim it:
 * while a status row shows there are no options for Enter or Tab to pick.
 */
function resolveCommandMenu(input: {
  commandsState: CommandsState;
  options: () => AgentAutocompleteOption[];
  providerLabel: string | null;
  error: Error | null;
  onRetry: () => void;
  emptyText: string;
  t: TFunction;
}): AutocompleteMenu {
  const { t } = input;
  if (input.commandsState === "loading") {
    const message = input.providerLabel
      ? t("agentAutocomplete.loadingProviderCommands", { provider: input.providerLabel })
      : t("agentAutocomplete.loadingCommands");
    return { options: [], status: { kind: "loading", message } };
  }
  if (input.commandsState === "error") {
    const title = input.providerLabel
      ? t("agentAutocomplete.providerCommandsFailed", { provider: input.providerLabel })
      : t("agentAutocomplete.commandsFailed");
    return {
      options: [],
      status: { kind: "error", title, reason: input.error?.message, onRetry: input.onRetry },
    };
  }
  return withEmptyStatus(input.options(), input.emptyText);
}

function resolveFileMenu(input: {
  options: () => AgentAutocompleteOption[];
  isPending: boolean;
  isLoading: boolean;
  error: unknown;
  t: TFunction;
}): AutocompleteMenu {
  const options = input.options();
  if (input.isPending || (input.isLoading && options.length === 0)) {
    return {
      options: [],
      status: { kind: "loading", message: input.t("agentAutocomplete.searchingWorkspace") },
    };
  }
  if (input.error instanceof Error) {
    return {
      options: [],
      status: {
        kind: "error",
        title: input.t("agentAutocomplete.filesFailed"),
        reason: input.error.message,
      },
    };
  }
  return withEmptyStatus(options, input.t("agentAutocomplete.noFiles"));
}

function withEmptyStatus(options: AgentAutocompleteOption[], emptyText: string): AutocompleteMenu {
  return options.length > 0
    ? { options, status: null }
    : { options, status: { kind: "empty", message: emptyText } };
}

/** How long a command menu waits for commands before it opens on a loading row. */
const COMMANDS_LOADING_REVEAL_MS = 300;

/**
 * Whether the open command menu has waited long enough to show a loading row. Commands that
 * arrive sooner paint the list as the first frame; once the wait is over, loading (a retry)
 * shows at once so the open menu never closes on itself.
 */
function useLoadingRevealed(isMenuOpen: boolean): boolean {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!isMenuOpen) {
      setRevealed(false);
      return undefined;
    }
    const timer = setTimeout(() => setRevealed(true), COMMANDS_LOADING_REVEAL_MS);
    return () => clearTimeout(timer);
  }, [isMenuOpen]);
  return revealed;
}

/** The names command rows and status rows show: the provider's label and each plugin's name. */
function useCommandSourceNames(input: {
  serverId: string;
  agentId: string;
  draftConfig: DraftCommandConfig | undefined;
  cwd: string;
  isCommandMenuOpen: boolean;
  commandsState: CommandsState;
  pluginCommandCount: number;
}): {
  providerLabel: string | null;
  pluginNames: ReadonlyMap<string, string>;
} {
  const agentProvider = useSessionStore(
    (state) => state.sessions[input.serverId]?.agents?.get(input.agentId)?.provider,
  );
  const provider = input.draftConfig?.provider ?? agentProvider;
  // Load provider snapshot for command loading/error labels.
  const { entries: providerEntries } = useProvidersSnapshot(input.serverId, {
    cwd: input.cwd,
    enabled: input.isCommandMenuOpen && input.commandsState !== "ready",
  });
  const pluginList = usePluginList(input.serverId, {
    enabled: input.isCommandMenuOpen && input.pluginCommandCount > 0,
  });
  const pluginNames = useMemo(
    () => new Map((pluginList.data ?? []).map((plugin) => [plugin.id, pluginDisplayName(plugin)])),
    [pluginList.data],
  );
  return {
    providerLabel: provider ? resolveProviderLabel(provider, providerEntries) : null,
    pluginNames,
  };
}

// A draft's agentId is a draft key the daemon does not know, so a draft lists
// commands by its config only, and not at all until that config is complete.
function resolveDraftCommandContext(draft: DraftCommandTarget | undefined) {
  const queryDraftConfig = resolveDraftQueryConfig(draft);
  const isDraftContext = draft !== undefined;
  return {
    isDraftContext,
    queryDraftConfig,
    canListCommands: !isDraftContext || queryDraftConfig !== undefined,
  };
}

function resolveCommandsEmptyText(args: {
  draft: DraftCommandTarget | undefined;
  t: TFunction;
}): string {
  if (args.draft?.status === "needs-project") {
    return args.t("agentAutocomplete.chooseProjectForCommands");
  }
  if (args.draft?.status === "needs-provider") {
    return args.t("agentAutocomplete.chooseModelForCommands");
  }
  return args.t("agentAutocomplete.noCommands");
}

function resolveActiveTriggers(input: {
  text: string;
  cursorIndex: number;
  occupiedRanges: readonly ComposerTextRange[];
}): {
  slashCommand: SlashCommandRange | null;
  fileMention: FileMentionRange | null;
  agentMention: TriggerMentionRange | null;
} {
  return {
    slashCommand: excludeOccupiedRange(
      findActiveSlashCommand({ text: input.text, cursorIndex: input.cursorIndex }),
      input.occupiedRanges,
    ),
    fileMention: excludeOccupiedRange(
      findActiveFileMention({ text: input.text, cursorIndex: input.cursorIndex }),
      input.occupiedRanges,
    ),
    agentMention: excludeOccupiedRange(
      findActiveAgentMention({ text: input.text, cursorIndex: input.cursorIndex }),
      input.occupiedRanges,
    ),
  };
}

function resolveActiveQuery(
  mode: AutocompleteMode,
  queries: { command: string; agent: string; file: string },
): string {
  if (mode === "command") return queries.command;
  if (mode === "agent") return queries.agent;
  return queries.file;
}

function resolveIsVisible(input: {
  baseIsVisible: boolean;
  mode: AutocompleteMode;
  optionsCount: number;
  status: AutocompleteStatus | null;
}): boolean {
  if (!input.baseIsVisible) return false;
  if (input.mode === "agent") {
    return input.optionsCount > 0 || input.status !== null;
  }
  return true;
}

function applyCommandSelection(args: {
  selected: Extract<
    AgentAutocompleteOption,
    { type: "client_command" | "plugin_command" | "provider_command" }
  >;
  current: AgentAutocompleteSnapshot;
  hasExplicitSnapshot: boolean;
  canExecuteClientSlashCommand?: boolean;
  onClientSlashCommand?: (command: ClientSlashCommand) => void;
  insertBadge?: UseAgentAutocompleteInput["insertBadge"];
  serverId: string;
  setUserInput: (nextValue: string) => void;
  onAutocompleteApplied?: () => void;
}): void {
  const { selected, current, insertBadge, setUserInput, onAutocompleteApplied } = args;
  if (args.hasExplicitSnapshot && !current.slashCommand) return;
  useCommandPickCountStore.getState().recordPick(selected.id, Date.now());
  if (
    selected.type === "client_command" &&
    selected.command.execution === "immediate" &&
    args.canExecuteClientSlashCommand &&
    args.onClientSlashCommand
  ) {
    args.onClientSlashCommand(selected.command);
    return;
  }
  if (!current.slashCommand) {
    setUserInput(`/${selected.id} `);
    onAutocompleteApplied?.();
    return;
  }
  if (
    !insertBadge?.(
      { start: current.slashCommand.start, end: current.slashCommand.end },
      {
        kind: selected.icon === "skill" ? "skill" : "command",
        // The badge icon already marks a command; the slash stays in the sent text.
        label: selected.id,
        text: `/${selected.id}`,
        // Plugin decorators look a pill up by its host.
        serverId: args.serverId,
      },
      true,
    )
  ) {
    setUserInput(
      applySlashCommandReplacement({
        text: current.text,
        command: current.slashCommand,
        commandName: selected.id,
      }),
    );
  }
  onAutocompleteApplied?.();
}

function applyAgentMentionSelection(args: {
  selected: AgentMentionOption;
  current: AgentAutocompleteSnapshot;
  insertBadge?: UseAgentAutocompleteInput["insertBadge"];
  serverId: string;
  setUserInput: UseAgentAutocompleteInput["setUserInput"];
  onAutocompleteApplied?: () => void;
}): void {
  const { selected, current, insertBadge, setUserInput, onAutocompleteApplied } = args;
  const mention = current.agentMention;
  if (!mention) return;
  const { entry } = selected;
  if (opensProjectWorkspaces(entry, mention.query) && entry.projectSlug) {
    // Keep the menu open on this project's workspaces: `$pas` becomes `$paseo/`.
    const token = `$${entry.projectSlug}/`;
    const cursor = mention.start + token.length;
    setUserInput(
      `${current.text.slice(0, mention.start)}${token}${current.text.slice(mention.end)}`,
      { start: cursor, end: cursor },
    );
    onAutocompleteApplied?.();
    return;
  }
  if (entry.kind === "skill")
    useCommandPickCountStore.getState().recordPick(entry.label, Date.now());
  if (entry.onSelect) {
    // The row acts instead of inserting: drop the `$query` and run it.
    const cursor = mention.start;
    setUserInput(`${current.text.slice(0, mention.start)}${current.text.slice(mention.end)}`, {
      start: cursor,
      end: cursor,
    });
    Promise.resolve()
      .then(entry.onSelect)
      .catch((error: unknown) => console.warn("[Plugins] Mention source onSelect failed", error));
    onAutocompleteApplied?.();
    return;
  }
  const inserted = insertBadge?.(
    { start: mention.start, end: mention.end },
    {
      kind: entry.kind,
      // Only a plugin's own rows carry their icon; other pills are drawn by the live decorators.
      customIcon: entry.kind === "plugin" ? entry.customIcon : undefined,
      label: entry.badgeLabel ?? entry.label,
      text: entry.emitText,
      provider: entry.provider,
      serverId: args.serverId,
      projectRootPath: entry.projectRootPath,
      profileIcon: entry.profileIcon,
      profileColor: entry.profileColor,
    },
    true,
  );
  if (!inserted) {
    setUserInput(
      applyTriggerMentionReplacement({ text: current.text, mention, emitText: entry.emitText }),
    );
  }
  onAutocompleteApplied?.();
}

function applyFileSelection(args: {
  selected: Extract<AgentAutocompleteOption, { type: "workspace_entry" }>;
  current: AgentAutocompleteSnapshot;
  insertBadge?: UseAgentAutocompleteInput["insertBadge"];
  setUserInput: (nextValue: string) => void;
  onAutocompleteApplied?: () => void;
}): void {
  const { selected, current, insertBadge, setUserInput, onAutocompleteApplied } = args;
  if (!current.fileMention) return;
  if (
    !insertBadge?.(
      { start: current.fileMention.start, end: current.fileMention.end },
      {
        kind: selected.icon === "directory" ? "directory" : "file",
        label: formatFileBadgeLabel(selected.entryPath),
        text: formatQuotedFileMentionPath(selected.entryPath),
      },
      true,
    )
  ) {
    setUserInput(
      applyFileMentionReplacement({
        text: current.text,
        mention: current.fileMention,
        relativePath: selected.entryPath,
      }),
    );
  }
  onAutocompleteApplied?.();
}

function applyAutocompleteSelection(args: {
  selected: AgentAutocompleteOption;
  current: AgentAutocompleteSnapshot;
  hasExplicitSnapshot: boolean;
  canExecuteClientSlashCommand?: boolean;
  onClientSlashCommand?: (command: ClientSlashCommand) => void;
  insertBadge?: UseAgentAutocompleteInput["insertBadge"];
  serverId: string;
  setUserInput: UseAgentAutocompleteInput["setUserInput"];
  onAutocompleteApplied?: () => void;
}): void {
  if (args.selected.type === "agent_mention") {
    applyAgentMentionSelection({ ...args, selected: args.selected });
    return;
  }
  if (args.selected.type === "workspace_entry") {
    applyFileSelection({ ...args, selected: args.selected });
    return;
  }
  applyCommandSelection({ ...args, selected: args.selected });
}

function resolveAutocompleteMenu(input: {
  baseIsVisible: boolean;
  mode: AutocompleteMode;
  buildOptions: () => AgentAutocompleteOption[];
  buildAgentOptions: () => AgentMentionOption[];
  fileSuggestionsQuery: { isPending: boolean; isLoading: boolean; error: unknown };
  commandsState: CommandsState;
  providerLabel: string | null;
  commandsError: Error | null;
  retryCommands: () => void;
  commandsEmptyText: string;
  t: TFunction;
}): AutocompleteMenu {
  if (!input.baseIsVisible) return { options: [], status: null };
  if (input.mode === "file") {
    return resolveFileMenu({
      options: input.buildOptions,
      isPending: input.fileSuggestionsQuery.isPending,
      isLoading: input.fileSuggestionsQuery.isLoading,
      error: input.fileSuggestionsQuery.error,
      t: input.t,
    });
  }
  if (input.mode === "agent") {
    return { options: input.buildAgentOptions(), status: null };
  }
  return resolveCommandMenu({
    commandsState: input.commandsState,
    options: input.buildOptions,
    providerLabel: input.providerLabel,
    error: input.commandsError,
    onRetry: input.retryCommands,
    emptyText: input.commandsEmptyText,
    t: input.t,
  });
}

/** Where the open menu's token starts, so Escape can dismiss that token and no other. */
function resolveActiveTokenKey(
  mode: AutocompleteMode,
  ranges: {
    slashCommand: SlashCommandRange | null;
    fileMention: FileMentionRange | null;
    agentMention: TriggerMentionRange | null;
  },
): string | null {
  const range = {
    command: ranges.slashCommand,
    file: ranges.fileMention,
    agent: ranges.agentMention,
  }[mode ?? "command"];
  return mode && range ? `${mode}:${range.start}` : null;
}

/**
 * A leading `/command` keeps its old Escape: clear the input. Every other menu closes and stays
 * closed for that token, so `$HOME` followed by Enter sends instead of tagging.
 */
function resolveEscapeHandler(input: {
  mode: AutocompleteMode;
  activeSlashCommand: SlashCommandRange | null;
  activeTokenKey: string | null;
  setUserInput: (nextValue: string) => void;
  dismissToken: (key: string) => void;
}): (() => void) | undefined {
  if (input.mode === "command" && input.activeSlashCommand?.position === "start") {
    return () => input.setUserInput("");
  }
  const key = input.activeTokenKey;
  return key ? () => input.dismissToken(key) : undefined;
}

function resolveFileQueryEnabled(input: {
  mode: AutocompleteMode;
  serverId: string;
  autocompleteCwd: string;
  client: unknown;
  isConnected: boolean;
}): boolean {
  return (
    input.mode === "file" &&
    Boolean(input.serverId) &&
    input.autocompleteCwd.length > 0 &&
    Boolean(input.client) &&
    input.isConnected
  );
}

const NO_COMMAND_PICKS: Readonly<Record<string, never>> = {};

const EMPTY_AGENT_MENTION_ENTRIES: AgentMentionEntry[] = [];

/**
 * Every open agent, workspace and project on this host, read from the store when the `$` menu
 * opens and kept until it closes. Rows rank by latest activity, which running agents keep
 * changing: a live subscription would reorder the menu under the highlighted row. What is
 * watched while open is whether each collection has anything yet. Agents and workspaces arrive in
 * separate store commits, so a menu opened between them fills in as each lands.
 */
export function useAgentMentionEntries(input: {
  enabled: boolean;
  serverId: string;
  agentId: string;
  untitledAgentLabel: string;
}): AgentMentionEntry[] {
  const hasAgents = useSessionStore(
    (state) => input.enabled && (state.sessions[input.serverId]?.agents.size ?? 0) > 0,
  );
  const hasWorkspaces = useSessionStore(
    (state) => input.enabled && (state.sessions[input.serverId]?.workspaces.size ?? 0) > 0,
  );
  const hasProjects = useSessionStore(
    (state) => input.enabled && (state.sessions[input.serverId]?.projects.size ?? 0) > 0,
  );
  return useMemo(() => {
    const session =
      hasAgents || hasWorkspaces || hasProjects
        ? useSessionStore.getState().sessions[input.serverId]
        : undefined;
    if (!session) return EMPTY_AGENT_MENTION_ENTRIES;
    return buildAgentMentionEntries({
      agents: session.agents.values(),
      workspaces: session.workspaces,
      projects: session.projects,
      currentAgentId: input.agentId,
      untitledAgentLabel: input.untitledAgentLabel,
    });
  }, [
    hasAgents,
    hasWorkspaces,
    hasProjects,
    input.serverId,
    input.agentId,
    input.untitledAgentLabel,
  ]);
}

export function useAgentAutocomplete(input: UseAgentAutocompleteInput): AgentAutocompleteResult {
  const { t } = useTranslation();
  const {
    userInput,
    cursorIndex,
    setUserInput,
    serverId,
    agentId,
    draft,
    onAutocompleteApplied,
    insertBadge,
    getBadgeRanges,
    onClientSlashCommand,
    canExecuteClientSlashCommand,
    pluginClientSlashCommands = [],
  } = input;

  const {
    slashCommand: activeSlashCommand,
    fileMention: activeFileMention,
    agentMention: agentMentionAtCursor,
  } = useMemo(
    () =>
      resolveActiveTriggers({
        text: userInput,
        cursorIndex,
        occupiedRanges: getBadgeRanges?.() ?? [],
      }),
    [cursorIndex, getBadgeRanges, userInput],
  );
  const commandFilterQuery = activeSlashCommand?.query ?? "";
  const fileFilterQuery = activeFileMention?.query ?? "";
  const [debouncedFileFilterQuery, setDebouncedFileFilterQuery] = useState(fileFilterQuery);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedFileFilterQuery(fileFilterQuery), 180);
    return () => clearTimeout(timer);
  }, [fileFilterQuery]);

  const { isDraftContext, queryDraftConfig, canListCommands } = useMemo(
    () => resolveDraftCommandContext(draft),
    [draft],
  );
  const canLoadCommands = resolveCanLoadCommands({ serverId, agentId, isDraftContext });

  const agentCwd = useSessionStore(
    (state) => state.sessions[serverId]?.agents?.get(agentId)?.cwd ?? "",
  );
  const autocompleteCwd = useMemo(() => {
    if (isDraftContext) {
      return queryDraftConfig?.cwd ?? "";
    }
    return agentCwd.trim();
  }, [agentCwd, isDraftContext, queryDraftConfig]);

  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);

  // A `$…` token at the cursor is a mention only while some row still matches it. Its entries
  // are read once when it opens, so deciding that on every keystroke never rebuilds them.
  const isAgentMenuOpen =
    agentMentionAtCursor !== null && activeFileMention === null && Boolean(serverId);
  const agentMentionEntries = useAgentMentionEntries({
    enabled: isAgentMenuOpen,
    serverId,
    agentId,
    untitledAgentLabel: t("agentAutocomplete.untitledAgent"),
  });
  // Profiles and models usually come from cache. Arriving late, they add their sections and
  // leave the rows already listed where they are.
  const { entries: providerEntries } = useProvidersSnapshot(serverId, {
    cwd: autocompleteCwd,
    enabled: isAgentMenuOpen,
  });
  const { profiles } = useAgentProfiles(isAgentMenuOpen ? serverId : null);
  const isCommandOrAgentMenuOpen = activeSlashCommand !== null || isAgentMenuOpen;
  const commandsQuery = useAutocompleteCommands({
    serverId,
    agentId,
    enabled: isCommandOrAgentMenuOpen && canLoadCommands && canListCommands,
    draftConfig: queryDraftConfig,
  });
  // Only the open `/` or `$` menu reads the picks: a pick elsewhere re-renders no other composer.
  const commandPicks = useCommandPickCountStore((state) =>
    isCommandOrAgentMenuOpen ? state.picks : NO_COMMAND_PICKS,
  );
  // Scored once as the menu opens, so rows hold still while the user types.
  const commandPickScores = useMemo(
    () => (isCommandOrAgentMenuOpen ? decayedPickScores(commandPicks, Date.now()) : {}),
    [commandPicks, isCommandOrAgentMenuOpen],
  );
  const pluginMentions = usePluginMentions({ serverId, enabled: isAgentMenuOpen });
  const { decorateEntries } = pluginMentions;
  const mentionEntries = useMemo(
    () =>
      isAgentMenuOpen
        ? decorateEntries([
            ...agentMentionEntries,
            ...buildProfileAndModelEntries({ snapshotEntries: providerEntries, profiles }),
            ...buildSkillMentionEntries({
              commands: commandsQuery.commands,
              pickScores: commandPickScores,
            }),
            ...pluginMentions.entries,
          ])
        : [],
    [
      agentMentionEntries,
      commandPickScores,
      commandsQuery.commands,
      decorateEntries,
      isAgentMenuOpen,
      pluginMentions.entries,
      profiles,
      providerEntries,
    ],
  );
  const agentMentionQuery = agentMentionAtCursor?.query ?? "";
  // Ranked once per keystroke: it decides whether the token is still a mention and fills the rows.
  const agentMatches = useMemo(
    () =>
      agentMentionAtCursor
        ? filterAndRankAgentMentionEntries(mentionEntries, agentMentionQuery)
        : [],
    [agentMentionAtCursor, agentMentionQuery, mentionEntries],
  );
  const activeAgentMention = agentMatches.length > 0 ? agentMentionAtCursor : null;

  const mode = resolveAutocompleteMode({
    showFileAutocomplete: activeFileMention !== null,
    showAgentAutocomplete: activeAgentMention !== null,
    showCommandAutocomplete: activeSlashCommand !== null,
  });
  const canShowAutocomplete = resolveAutocompleteIsVisible({
    mode,
    canLoadCommands,
    serverId,
    autocompleteCwd,
  });

  const commandsState = resolveCommandsState({
    canListCommands,
    isLoading: commandsQuery.isLoading,
    isError: commandsQuery.isError,
  });
  const isCommandMenuOpen = mode === "command" && canShowAutocomplete;
  const isLoadingRevealed = useLoadingRevealed(isCommandMenuOpen);
  const { providerLabel, pluginNames } = useCommandSourceNames({
    serverId,
    agentId,
    draftConfig: queryDraftConfig,
    cwd: autocompleteCwd,
    isCommandMenuOpen,
    commandsState,
    pluginCommandCount: pluginClientSlashCommands.length,
  });
  const baseIsVisible =
    canShowAutocomplete &&
    !(isCommandMenuOpen && commandsState === "loading" && !isLoadingRevealed);

  const fileSuggestionsQuery = useQuery({
    queryKey: [
      "directorySuggestions",
      serverId,
      autocompleteCwd,
      debouncedFileFilterQuery,
      true,
      true,
    ],
    queryFn: async (): Promise<DirectorySuggestionEntry[]> => {
      if (!client) {
        throw new Error(t("common.errors.daemonClientUnavailable"));
      }
      const response = await client.getDirectorySuggestions({
        cwd: autocompleteCwd,
        query: debouncedFileFilterQuery,
        limit: 50,
        includeFiles: true,
        includeDirectories: true,
      });
      if (response.error) {
        throw new Error(response.error);
      }
      return mapDirectorySuggestionsToEntries(response);
    },
    enabled: resolveFileQueryEnabled({
      mode,
      serverId,
      autocompleteCwd,
      client,
      isConnected,
    }),
    retry: false,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });

  const commandsEmptyText = resolveCommandsEmptyText({ draft, t });
  const retryCommandsQuery = commandsQuery.retry;
  const retryCommands = useCallback(() => {
    retryCommandsQuery();
    // Pressing Retry takes focus on web; hand it back so the user keeps typing the command.
    onAutocompleteApplied?.();
  }, [onAutocompleteApplied, retryCommandsQuery]);
  // A decorator's boost moves a command up the `/` menu like picks do.
  const { decorate: decorateMention } = pluginMentions;
  const isSlashMenuOpen = activeSlashCommand !== null;
  const slashPickScores = useMemo(() => {
    if (!isSlashMenuOpen) return commandPickScores;
    const boosted: Record<string, number> = { ...commandPickScores };
    for (const command of commandsQuery.commands) {
      const boost = decorateMention({
        kind: command.kind === "skill" ? "skill" : "command",
        id: command.name,
        label: command.name,
        description: command.description || undefined,
        text: `/${command.name}`,
      }).scoreBoost;
      if (boost) boosted[command.name] = (boosted[command.name] ?? 0) + boost;
    }
    return boosted;
  }, [isSlashMenuOpen, commandPickScores, commandsQuery.commands, decorateMention]);
  const { options, status } = useMemo<AutocompleteMenu>(
    () =>
      resolveAutocompleteMenu({
        baseIsVisible,
        mode,
        buildOptions: () =>
          buildAutocompleteOptions({
            activeFileMention,
            commandFilterQuery,
            commandPickScores: slashPickScores,
            decorateMention: pluginMentions.decorate,
            commands: commandsQuery.commands,
            pluginCommands: pluginClientSlashCommands,
            pluginNames,
            activeSlashCommand,
            fileSuggestions: fileSuggestionsQuery.data ?? [],
            isDraftContext,
            mode,
            t,
          }),
        buildAgentOptions: () =>
          activeAgentMention
            ? buildAgentMentionOptions({
                entries: mentionEntries,
                matches: agentMatches,
                mention: activeAgentMention,
                serverId,
                t,
              })
            : [],
        fileSuggestionsQuery,
        commandsState,
        providerLabel,
        commandsError: commandsQuery.error,
        retryCommands,
        commandsEmptyText,
        t,
      }),
    [
      activeAgentMention,
      agentMatches,
      activeFileMention,
      activeSlashCommand,
      baseIsVisible,
      commandFilterQuery,
      slashPickScores,
      pluginMentions.decorate,
      commandsEmptyText,
      commandsQuery.commands,
      commandsQuery.error,
      commandsState,
      fileSuggestionsQuery,
      isDraftContext,
      mentionEntries,
      mode,
      pluginClientSlashCommands,
      pluginNames,
      providerLabel,
      retryCommands,
      serverId,
      t,
    ],
  );

  const activeTokenKey = resolveActiveTokenKey(mode, {
    slashCommand: activeSlashCommand,
    fileMention: activeFileMention,
    agentMention: activeAgentMention,
  });
  const [dismissedTokenKey, setDismissedTokenKey] = useState<string | null>(null);
  // Leaving the token forgets the dismissal, so the next `$` opens its menu again.
  useEffect(() => {
    if (activeTokenKey === null) setDismissedTokenKey(null);
  }, [activeTokenKey]);
  const isVisible =
    activeTokenKey !== dismissedTokenKey &&
    resolveIsVisible({
      baseIsVisible,
      mode,
      optionsCount: options.length,
      status,
    });

  const onSelectOption = useCallback(
    (option: AutocompleteOption, snapshot?: AgentAutocompleteInputSnapshot) => {
      const current = resolveAgentAutocompleteSnapshot({
        input: snapshot,
        userInput,
        cursorIndex,
        activeSlashCommand,
        activeFileMention,
        activeAgentMention,
        occupiedRanges: getBadgeRanges?.() ?? [],
      });
      applyAutocompleteSelection({
        selected: option as AgentAutocompleteOption,
        current,
        hasExplicitSnapshot: Boolean(snapshot),
        canExecuteClientSlashCommand,
        onClientSlashCommand,
        insertBadge,
        serverId,
        setUserInput,
        onAutocompleteApplied,
      });
    },
    [
      canExecuteClientSlashCommand,
      getBadgeRanges,
      onAutocompleteApplied,
      onClientSlashCommand,
      insertBadge,
      serverId,
      setUserInput,
      userInput,
      cursorIndex,
      activeAgentMention,
      activeFileMention,
      activeSlashCommand,
    ],
  );

  const selectOptionFromKeyPress = useCallback(
    (option: AutocompleteOption, event?: AgentAutocompleteKeyPressEvent) => {
      // The cursor reaches the menu after paint, so a key can land while the options still
      // belong to an older query. Never pick from that list. A click picks what the user sees.
      if (
        mode === "command" &&
        event &&
        !isSameSlashCommand(
          findActiveSlashCommand({
            text: event.input.text,
            cursorIndex: event.input.selection.start,
          }),
          activeSlashCommand,
        )
      ) {
        return;
      }
      onSelectOption(option, event?.input);
    },
    [activeSlashCommand, mode, onSelectOption],
  );

  const activeQuery = resolveActiveQuery(mode, {
    command: commandFilterQuery,
    agent: agentMentionQuery,
    file: fileFilterQuery,
  });

  const { selectedIndex, onKeyPress } = useAutocomplete({
    isVisible,
    options,
    query: activeQuery,
    onSelectOption: selectOptionFromKeyPress,
    onEscape: resolveEscapeHandler({
      mode,
      activeSlashCommand,
      activeTokenKey,
      setUserInput,
      dismissToken: setDismissedTokenKey,
    }),
  });

  return {
    isVisible,
    options,
    selectedIndex,
    status,
    onSelectOption,
    onKeyPress,
  };
}
