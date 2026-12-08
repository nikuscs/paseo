import { contrastRatio, mixHexColors } from "@/utils/color";

/*
 * Reference chip accents: the ink of an inline reference (file, skill, model…) in chat, sent
 * messages and the composer. One hue per kind, from the same OKLCH set for both schemes: light
 * at L=0.55 and dark at L=0.74, chroma per kind. A theme whose surface is too close to a hue
 * pulls that hue toward its foreground until the label reads as text (4.5:1).
 */

export type ChipAccentKind =
  | "file"
  | "skill"
  | "command"
  | "model"
  | "agent"
  | "workspace"
  | "profile"
  | "plugin";

export type ChipAccents = Readonly<Record<ChipAccentKind, string>>;

const lightChipHues: ChipAccents = {
  file: "#008199",
  skill: "#9b4ba8",
  command: "#5d63cd",
  model: "#7e7400",
  agent: "#008781",
  workspace: "#448247",
  profile: "#a26000",
  plugin: "#c0467a",
};

const darkChipHues: ChipAccents = {
  file: "#45bcd6",
  skill: "#d986e6",
  command: "#939fff",
  model: "#b7af41",
  agent: "#2ac3bb",
  workspace: "#7dbd7f",
  profile: "#e09a3f",
  plugin: "#ef7fab",
};

/**
 * Brand marks for providers that have a colour of their own. A model or agent chip takes its
 * provider's colour; providers with a black-and-white mark (Codex, OpenCode) keep the kind hue.
 */
const PROVIDER_BRAND_COLORS: Readonly<Record<string, string>> = {
  claude: "#d97757",
  antigravity: "#5b87bf",
  copilot: "#8957e5",
  kiro: "#9046ff",
};

const CHIP_TEXT_CONTRAST = 4.5;

/** `hex`, moved toward `foreground` just far enough to read as text on every surface given. */
function readableOn(hex: string, surfaces: readonly string[], foreground: string): string {
  const reads = (color: string) =>
    surfaces.every((surface) => contrastRatio(color, surface) >= CHIP_TEXT_CONTRAST);
  if (reads(hex)) return hex;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 10; step += 1) {
    const middle = (low + high) / 2;
    if (reads(mixHexColors(hex, foreground, middle))) high = middle;
    else low = middle;
  }
  return mixHexColors(hex, foreground, high);
}

function mapAccents<T extends string>(
  source: Readonly<Record<T, string>>,
  surfaces: readonly string[],
  foreground: string,
): Readonly<Record<T, string>> {
  const entries = Object.entries(source) as [T, string][];
  return Object.fromEntries(
    entries.map(([key, hex]) => [key, readableOn(hex, surfaces, foreground)]),
  ) as Record<T, string>;
}

/**
 * Chip accents for one theme. `surfaces` are the backgrounds chips sit on: the chat canvas and
 * the composer and message surfaces.
 */
export function buildChipColors(input: {
  scheme: "light" | "dark";
  surfaces: readonly string[];
  foreground: string;
}): { chip: ChipAccents; chipBrand: Readonly<Record<string, string>> } {
  const hues = input.scheme === "light" ? lightChipHues : darkChipHues;
  return {
    chip: mapAccents(hues, input.surfaces, input.foreground),
    chipBrand: mapAccents(PROVIDER_BRAND_COLORS, input.surfaces, input.foreground),
  };
}
