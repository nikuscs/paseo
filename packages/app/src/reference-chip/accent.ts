import type { ComposerBadgeKind, ComposerBadgeSpec } from "@/composer/mentions";
import type { ChipAccentKind } from "@/styles/chip-colors";
import type { Theme } from "@/styles/theme";

const ACCENT_KIND: Readonly<Record<ComposerBadgeKind, ChipAccentKind>> = {
  file: "file",
  directory: "file",
  image: "file",
  skill: "skill",
  command: "command",
  model: "model",
  agent: "agent",
  profile: "profile",
  workspace: "workspace",
  project: "workspace",
  plugin: "plugin",
};

/** The ink of a chip's label: its provider's brand for models and agents, else its kind's. */
export function chipAccent(
  colors: Theme["colors"],
  badge: Pick<ComposerBadgeSpec, "kind" | "provider">,
): string {
  const brand =
    badge.provider && (badge.kind === "model" || badge.kind === "agent")
      ? colors.chipBrand[badge.provider]
      : undefined;
  return brand ?? colors.chip[ACCENT_KIND[badge.kind]];
}
