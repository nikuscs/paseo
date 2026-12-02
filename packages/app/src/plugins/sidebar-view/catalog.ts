import type { InstalledPlugin } from "../types";
import type { SidebarViewSelectionState } from "./selection";

export interface SidebarViewEntry {
  id: string;
  title: string;
  plugin: InstalledPlugin;
  view: InstalledPlugin["sidebarViews"][number];
}

export type SidebarViewResolution =
  | { status: "loading" }
  | { status: "error"; error: Error }
  | { status: "default" }
  | { status: "plugin"; entry: SidebarViewEntry };

export interface ResolveSidebarViewInput {
  selection: SidebarViewSelectionState;
  installed: readonly InstalledPlugin[];
  catalogsPending: boolean;
}

export function sidebarViews(plugins: readonly InstalledPlugin[]): SidebarViewEntry[] {
  const entries = new Map<string, SidebarViewEntry>();
  for (const plugin of plugins) {
    for (const view of plugin.sidebarViews) {
      const id = `${plugin.id}/${view.id}`;
      if (!entries.has(id))
        entries.set(id, {
          id,
          title: plugin.i18n.resolve(view.title, plugin.locale),
          plugin,
          view,
        });
    }
  }
  return [...entries.values()];
}

export function resolveSidebarView({
  selection,
  installed,
  catalogsPending,
}: ResolveSidebarViewInput): SidebarViewResolution {
  if (selection.status === "loading") return { status: "loading" };
  if (selection.status === "error") return { status: "error", error: selection.error };
  if (selection.selection === "default") return { status: "default" };
  const entry = sidebarViews(installed).find((view) => view.id === selection.selection);
  if (entry) return { status: "plugin", entry };
  if (catalogsPending) return { status: "loading" };
  return { status: "default" };
}
