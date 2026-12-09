import { parsePluginIcon } from "../icons";
import {
  PluginButtonStore,
  PluginChangesMenuItemStore,
  PluginSidebarFooterIconStore,
} from "./model";

export const pluginButtonStore = new PluginButtonStore({
  parseIcon: (icon) => parsePluginIcon("Plugin button", icon),
});

export const pluginSidebarFooterIconStore = new PluginSidebarFooterIconStore({
  parseIcon: (icon) => parsePluginIcon("Plugin sidebar footer icon", icon),
});

export const pluginChangesMenuItemStore = new PluginChangesMenuItemStore({
  parseIcon: (icon) => parsePluginIcon("Plugin changes menu item", icon),
});
