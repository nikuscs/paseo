import { parsePluginIcon } from "../icons";
import { PluginButtonStore, PluginSidebarFooterIconStore } from "./model";

export const pluginButtonStore = new PluginButtonStore({
  parseIcon: (icon) => parsePluginIcon("Plugin button", icon),
});

export const pluginSidebarFooterIconStore = new PluginSidebarFooterIconStore({
  parseIcon: (icon) => parsePluginIcon("Plugin sidebar footer icon", icon),
});
