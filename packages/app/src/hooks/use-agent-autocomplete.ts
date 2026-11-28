import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type { AutocompleteOption, AutocompleteStatus } from "@/components/ui/autocomplete";
import { findHighlightRanges } from "@/components/ui/highlighted-text-segments";
import { useAgentProfiles } from "@/agent-profiles";
import {
  buildAgentMentionOptions,
  type AgentMentionOption,
  buildModelAutocompleteOptions,
  resolveModelAutocompleteMenu,
  type ModelAutocompleteOption,
} from "@/composer/mention-ui";
import {
  isRangeOverlappingAny,
  type ComposerBadgeSpec,
  type ComposerTextRange,
  applyModelMentionReplacement,
  buildModelAutocompleteEntries,
  findActiveModelMention,
  type ModelAutocompleteEntry,
  type ModelMentionRange,
  buildAgentMentionEntries,
  findActiveAgentMention,
  opensProjectWorkspaces,
  type AgentMentionEntry,
  type AgentMentionRange,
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
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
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
  | ModelAutocompleteOption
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
  modelMention: ModelMentionRange | null;
  agentMention: AgentMentionRange | null;
}

function excludeOccupiedRange<TRange extends ComposerTextRange>(
  range: TRange | null,
  occupied: readonly ComposerTextRange[],
): TRange | null {
  if (!range || occupied.length === 0) return range;
  return isRangeOverlappingAny(range, occupied) ? null : range;
}

function resolveAgentAutocompleteSnapshot(input: {
  input?: AgentAutocompleteInputSnapshot;
  userInput: string;
  cursorIndex: number;
  activeSlashCommand: SlashCommandRange | null;
  activeFileMention: FileMentionRange | null;
  activeModelMention: ModelMentionRange | null;
  activeAgentMention: AgentMentionRange | null;
  occupiedRanges: readonly ComposerTextRange[];
}): AgentAutocompleteSnapshot {
  if (!input.input) {
    return {
      text: input.userInput,
      slashCommand: input.activeSlashCommand,
      fileMention: input.activeFileMention,
      modelMention: input.activeModelMention,
      agentMention: input.activeAgentMention,
    };
  }

  const text = input.input.text;
  const cursorIndex = input.input.selection.start;
  return {
    text,
    slashCommand: excludeOccupiedRange(
      findActiveSlashCommand({ text, cursorIndex }),
      input.occupiedRanges,
    ),
    fileMention: excludeOccupiedRange(
      findActiveFileMention({ text, cursorIndex }),
      input.occupiedRanges,
    ),
    modelMention: excludeOccupiedRange(
      findActiveModelMention({ text, cursorIndex }),
      input.occupiedRanges,
    ),
    agentMention: excludeOccupiedRange(
      findActiveAgentMention({ text, cursorIndex }),
      input.occupiedRanges,
    ),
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
  | { source: "provider"; command: AgentSlashCommand };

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

function mapCommandToOption(
  entry: AvailableCommand,
  context: CommandOptionContext,
): AgentAutocompleteOption {
  const command = entry.command;
  const base = {
    id: command.name,
    label: `/${command.name}`,
    // The label carries a leading slash the query does not.
    labelMatches: findHighlightRanges(context.query, command.name).map((range) => ({
      start: range.start + 1,
      length: range.length,
    })),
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
  return {
    ...base,
    type: "provider_command",
    icon: isSkill ? "skill" : "command",
    description: entry.command.description,
    tag: isSkill ? context.t("agentAutocomplete.skillTag") : undefined,
  };
}

type AutocompleteMode = "command" | "file" | "model" | "agent" | null;

interface BuildAutocompleteOptionsInput {
  mode: AutocompleteMode;
  commands: AgentSlashCommand[];
  pluginCommands: readonly PluginClientSlashCommand[];
  pluginNames: ReadonlyMap<string, string>;
  isDraftContext: boolean;
  commandFilterQuery: string;
  activeSlashCommand: SlashCommandRange | null;
  activeFileMention: FileMentionRange | null;
  activeModelMention: ModelMentionRange | null;
  fileSuggestions: DirectorySuggestionEntry[];
  modelEntries: readonly ModelAutocompleteEntry[];
  serverId: string;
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
    const availableCommands: AvailableCommand[] =
      input.activeSlashCommand?.position === "inline"
        ? filterInlineSkillCommandEntries(providerCommands)
        : rootCommands;
    const matches = filterAndRankCommandAutocompleteEntries(
      availableCommands,
      input.commandFilterQuery,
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

  const activeModelMention = input.activeModelMention;
  if (input.mode === "model" && activeModelMention) {
    return buildModelAutocompleteOptions({
      entries: input.modelEntries,
      mention: activeModelMention,
      serverId: input.serverId,
      t: input.t,
    });
  }

  return [];
}

function resolveAutocompleteMode(args: {
  showFileAutocomplete: boolean;
  showModelAutocomplete: boolean;
  showAgentAutocomplete: boolean;
  showCommandAutocomplete: boolean;
}): AutocompleteMode {
  if (args.showFileAutocomplete) {
    return "file";
  }
  if (args.showModelAutocomplete) {
    return "model";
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
  if (args.mode === "model" || args.mode === "agent") {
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
  isModelMenuOpen: boolean;
  commandsState: CommandsState;
  pluginCommandCount: number;
}): {
  provider: string | undefined;
  providerLabel: string | null;
  providerEntries: ProviderSnapshotEntry[] | undefined;
  isProvidersLoading: boolean;
  pluginNames: ReadonlyMap<string, string>;
} {
  const agentProvider = useSessionStore(
    (state) => state.sessions[input.serverId]?.agents?.get(input.agentId)?.provider,
  );
  const provider = input.draftConfig?.provider ?? agentProvider;
  // Load provider snapshot for model autocomplete or command loading/error labels.
  const { entries: providerEntries, isLoading: isProvidersLoading } = useProvidersSnapshot(
    input.serverId,
    {
      cwd: input.cwd,
      enabled:
        input.isModelMenuOpen || (input.isCommandMenuOpen && input.commandsState !== "ready"),
    },
  );
  const pluginList = usePluginList(input.serverId, {
    enabled: input.isCommandMenuOpen && input.pluginCommandCount > 0,
  });
  const pluginNames = useMemo(
    () => new Map((pluginList.data ?? []).map((plugin) => [plugin.id, pluginDisplayName(plugin)])),
    [pluginList.data],
  );
  return {
    provider,
    providerLabel: provider ? resolveProviderLabel(provider, providerEntries) : null,
    providerEntries,
    isProvidersLoading,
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
  modelMention: ModelMentionRange | null;
  agentMention: AgentMentionRange | null;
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
    modelMention: excludeOccupiedRange(
      findActiveModelMention({ text: input.text, cursorIndex: input.cursorIndex }),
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
  queries: { command: string; model: string; agent: string; file: string },
): string {
  if (mode === "command") return queries.command;
  if (mode === "model") return queries.model;
  if (mode === "agent") return queries.agent;
  return queries.file;
}

function resolveIsVisible(input: {
  canShowAutocomplete: boolean;
  isCommandMenuOpen: boolean;
  commandsState: CommandsState;
  isLoadingRevealed: boolean;
  mode: AutocompleteMode;
  optionsCount: number;
  status: AutocompleteStatus | null;
}): boolean {
  const base =
    input.canShowAutocomplete &&
    !(input.isCommandMenuOpen && input.commandsState === "loading" && !input.isLoadingRevealed);
  if (!base) return false;
  if (input.mode === "model" || input.mode === "agent") {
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
  setUserInput: (nextValue: string) => void;
  onAutocompleteApplied?: () => void;
}): void {
  const { selected, current, insertBadge, setUserInput, onAutocompleteApplied } = args;
  if (args.hasExplicitSnapshot && !current.slashCommand) return;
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
    insertBadge?.(
      { start: current.slashCommand.start, end: current.slashCommand.end },
      {
        kind: selected.icon === "skill" ? "skill" : "command",
        // The badge icon already marks a command; the slash stays in the sent text.
        label: selected.id,
        text: `/${selected.id}`,
      },
      true,
    )
  ) {
    onAutocompleteApplied?.();
    return;
  }
  setUserInput(
    applySlashCommandReplacement({
      text: current.text,
      command: current.slashCommand,
      commandName: selected.id,
    }),
  );
  onAutocompleteApplied?.();
}

function applyModelSelection(args: {
  selected: Extract<AgentAutocompleteOption, { type: "model_entry" }>;
  current: AgentAutocompleteSnapshot;
  insertBadge?: UseAgentAutocompleteInput["insertBadge"];
  serverId: string;
  setUserInput: (nextValue: string) => void;
  onAutocompleteApplied?: () => void;
}): void {
  const { selected, current, insertBadge, setUserInput, onAutocompleteApplied } = args;
  if (!current.modelMention) return;
  if (
    insertBadge?.(
      { start: current.modelMention.start, end: current.modelMention.end },
      {
        kind: selected.entry.kind,
        label: selected.entry.label,
        text: selected.entry.emitText,
        provider: selected.entry.provider,
        serverId: args.serverId,
        profileIcon: selected.entry.profileIcon,
        profileColor: selected.entry.profileColor,
      },
      true,
    )
  ) {
    onAutocompleteApplied?.();
    return;
  }
  setUserInput(
    applyModelMentionReplacement({
      text: current.text,
      mention: current.modelMention,
      emitText: selected.entry.emitText,
    }),
  );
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
  const inserted = insertBadge?.(
    { start: mention.start, end: mention.end },
    {
      kind: entry.kind,
      label: entry.label,
      text: entry.emitText,
      provider: entry.provider,
      serverId: args.serverId,
      projectRootPath: entry.projectRootPath,
    },
    true,
  );
  if (!inserted) {
    setUserInput(
      applyModelMentionReplacement({ text: current.text, mention, emitText: entry.emitText }),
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
    insertBadge?.(
      { start: current.fileMention.start, end: current.fileMention.end },
      {
        kind: selected.icon === "directory" ? "directory" : "file",
        label: formatFileBadgeLabel(selected.entryPath),
        text: formatQuotedFileMentionPath(selected.entryPath),
      },
      true,
    )
  ) {
    onAutocompleteApplied?.();
    return;
  }
  setUserInput(
    applyFileMentionReplacement({
      text: current.text,
      mention: current.fileMention,
      relativePath: selected.entryPath,
    }),
  );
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
  if (args.selected.type === "model_entry") {
    applyModelSelection({ ...args, selected: args.selected });
    return;
  }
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

function resolveAutocompleteCwd(
  isDraftContext: boolean,
  queryDraftConfig: DraftCommandConfig | undefined,
  agentCwd: string,
): string {
  return isDraftContext ? (queryDraftConfig?.cwd ?? "") : agentCwd.trim();
}

function resolveAutocompleteMenu(input: {
  baseIsVisible: boolean;
  mode: AutocompleteMode;
  buildOptions: () => AgentAutocompleteOption[];
  buildModelOptions: () => ModelAutocompleteOption[];
  buildAgentOptions: () => AgentMentionOption[];
  fileSuggestionsQuery: { isPending: boolean; isLoading: boolean; error: unknown };
  isProvidersLoading: boolean;
  hasModelEntries: boolean;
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
  if (input.mode === "model") {
    return resolveModelAutocompleteMenu({
      options: input.buildModelOptions,
      isLoading: input.isProvidersLoading,
      hasEntries: input.hasModelEntries,
      t: input.t,
    });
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
    modelMention: ModelMentionRange | null;
    agentMention: AgentMentionRange | null;
  },
): string | null {
  const range = {
    command: ranges.slashCommand,
    file: ranges.fileMention,
    model: ranges.modelMention,
    agent: ranges.agentMention,
  }[mode ?? "command"];
  return mode && range ? `${mode}:${range.start}` : null;
}

/**
 * A leading `/command` keeps its old Escape: clear the input. Every other menu closes and stays
 * closed for that token, so `$HOME` or `#todo` followed by Enter sends instead of tagging.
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

const EMPTY_AGENT_MENTION_ENTRIES: AgentMentionEntry[] = [];

/** Every open agent and project on this host, read only while the `$` menu is open. */
function useAgentMentionEntries(input: {
  enabled: boolean;
  serverId: string;
  agentId: string;
  untitledAgentLabel: string;
}): AgentMentionEntry[] {
  // Select the three maps, not the session: the session object changes on every streamed event.
  const agents = useSessionStore((state) =>
    input.enabled ? state.sessions[input.serverId]?.agents : undefined,
  );
  const workspaces = useSessionStore((state) =>
    input.enabled ? state.sessions[input.serverId]?.workspaces : undefined,
  );
  const projects = useSessionStore((state) =>
    input.enabled ? state.sessions[input.serverId]?.projects : undefined,
  );
  return useMemo(() => {
    if (!agents || !workspaces || !projects) return EMPTY_AGENT_MENTION_ENTRIES;
    return buildAgentMentionEntries({
      agents: agents.values(),
      workspaces,
      projects,
      currentAgentId: input.agentId,
      currentWorkspaceId: agents.get(input.agentId)?.workspaceId,
      untitledAgentLabel: input.untitledAgentLabel,
    });
  }, [agents, workspaces, projects, input.agentId, input.untitledAgentLabel]);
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
    modelMention: activeModelMention,
    agentMention: activeAgentMention,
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
  const modelFilterQuery = activeModelMention?.query ?? "";
  const agentFilterQuery = activeAgentMention?.query ?? "";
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
  const autocompleteCwd = useMemo(
    () => resolveAutocompleteCwd(isDraftContext, queryDraftConfig, agentCwd),
    [agentCwd, isDraftContext, queryDraftConfig],
  );

  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);

  const mode = resolveAutocompleteMode({
    showFileAutocomplete: activeFileMention !== null,
    showModelAutocomplete: activeModelMention !== null,
    showAgentAutocomplete: activeAgentMention !== null,
    showCommandAutocomplete: activeSlashCommand !== null,
  });
  const canShowAutocomplete = resolveAutocompleteIsVisible({
    mode,
    canLoadCommands,
    serverId,
    autocompleteCwd,
  });

  const commandsQuery = useAutocompleteCommands({
    serverId,
    agentId,
    enabled: mode === "command" && canLoadCommands && canListCommands,
    draftConfig: queryDraftConfig,
  });
  const commandsState = resolveCommandsState({
    canListCommands,
    isLoading: commandsQuery.isLoading,
    isError: commandsQuery.isError,
  });
  const isCommandMenuOpen = mode === "command" && canShowAutocomplete;
  const isModelMenuOpen = mode === "model" && canShowAutocomplete;
  const isAgentMenuOpen = mode === "agent" && canShowAutocomplete;
  const agentMentionEntries = useAgentMentionEntries({
    enabled: isAgentMenuOpen,
    serverId,
    agentId,
    untitledAgentLabel: t("agentAutocomplete.untitledAgent"),
  });
  const isLoadingRevealed = useLoadingRevealed(isCommandMenuOpen);
  const {
    provider: currentProvider,
    providerLabel,
    providerEntries,
    isProvidersLoading,
    pluginNames,
  } = useCommandSourceNames({
    serverId,
    agentId,
    draftConfig: queryDraftConfig,
    cwd: autocompleteCwd,
    isCommandMenuOpen,
    isModelMenuOpen,
    commandsState,
    pluginCommandCount: pluginClientSlashCommands.length,
  });
  const { profiles } = useAgentProfiles(isModelMenuOpen ? serverId : null);
  const modelEntries = useMemo(
    () =>
      isModelMenuOpen
        ? buildModelAutocompleteEntries({
            snapshotEntries: providerEntries,
            profiles,
            currentProvider,
          })
        : [],
    [currentProvider, isModelMenuOpen, profiles, providerEntries],
  );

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
  const { options, status } = useMemo<AutocompleteMenu>(
    () =>
      resolveAutocompleteMenu({
        baseIsVisible,
        mode,
        buildOptions: () =>
          buildAutocompleteOptions({
            activeFileMention,
            activeModelMention,
            commandFilterQuery,
            commands: commandsQuery.commands,
            pluginCommands: pluginClientSlashCommands,
            pluginNames,
            activeSlashCommand,
            fileSuggestions: fileSuggestionsQuery.data ?? [],
            modelEntries,
            serverId,
            isDraftContext,
            mode,
            t,
          }),
        buildModelOptions: () =>
          activeModelMention
            ? buildModelAutocompleteOptions({
                entries: modelEntries,
                mention: activeModelMention,
                serverId,
                t,
              })
            : [],
        buildAgentOptions: () =>
          activeAgentMention
            ? buildAgentMentionOptions({
                entries: agentMentionEntries,
                mention: activeAgentMention,
                serverId,
                t,
              })
            : [],
        fileSuggestionsQuery,
        isProvidersLoading,
        hasModelEntries: modelEntries.length > 0,
        commandsState,
        providerLabel,
        commandsError: commandsQuery.error,
        retryCommands,
        commandsEmptyText,
        t,
      }),
    [
      activeAgentMention,
      activeFileMention,
      activeModelMention,
      activeSlashCommand,
      agentMentionEntries,
      baseIsVisible,
      commandFilterQuery,
      commandsEmptyText,
      commandsQuery.commands,
      commandsQuery.error,
      commandsState,
      fileSuggestionsQuery,
      isDraftContext,
      isProvidersLoading,
      mode,
      modelEntries,
      pluginClientSlashCommands,
      pluginNames,
      providerLabel,
      retryCommands,
      serverId,
      t,
    ],
  );

  // Close `#model` menu on no matches so prose like `#todo` never leaves an empty popover open.
  const activeTokenKey = resolveActiveTokenKey(mode, {
    slashCommand: activeSlashCommand,
    fileMention: activeFileMention,
    modelMention: activeModelMention,
    agentMention: activeAgentMention,
  });
  const [dismissedTokenKey, setDismissedTokenKey] = useState<string | null>(null);
  // Leaving the token forgets the dismissal, so the next `$` or `#` opens its menu again.
  useEffect(() => {
    if (activeTokenKey === null) setDismissedTokenKey(null);
  }, [activeTokenKey]);
  const isVisible =
    activeTokenKey !== dismissedTokenKey &&
    resolveIsVisible({
      canShowAutocomplete,
      isCommandMenuOpen,
      commandsState,
      isLoadingRevealed,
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
        activeModelMention,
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
      activeModelMention,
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
    model: modelFilterQuery,
    agent: agentFilterQuery,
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
