import { useSyncExternalStore } from "react";
import { DEFAULT_UI_FONT_STACK } from "@/styles/theme";

export interface InstalledFontFamiliesResult {
  readonly families: readonly string[];
  readonly status: "granted" | "denied" | "unsupported";
}

export type FontEnumerationState =
  | { readonly status: "unknown" }
  | { readonly status: "granted"; readonly families: readonly string[] }
  | { readonly status: "unavailable" };

interface LocalFontFaceLike {
  readonly family: string;
}

type WindowWithLocalFonts = Window & {
  queryLocalFonts?: () => Promise<readonly LocalFontFaceLike[]>;
};

export function quoteFontFamilyName(name: string): string {
  const bare = name.trim();
  if (bare.length === 0) return "";
  if (/^(['"]).*\1$/.test(bare)) return bare;
  if (/^[a-zA-Z][a-zA-Z0-9-]*$/.test(bare)) return bare;
  return `"${bare.replaceAll('"', "")}"`;
}

export function formatCssFontFamilies(input: string): string | null {
  const families = input
    .split(",")
    .map(quoteFontFamilyName)
    .filter((name) => name.length > 0);
  return families.length > 0 ? families.join(", ") : null;
}

const SF_MONO_PREVIEW_STACK = '"SF Mono", SFMono-Regular, Menlo, monospace';

// Synthetic Apple labels (e.g. "SF Pro", "SF Mono") are not always exposed as
// named CSS families on macOS, so route them through the platform stacks.
export function displayFontFamily(family: string): string {
  const label = family
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2")
    .trim()
    .toLowerCase();
  if (label === "sf pro") return DEFAULT_UI_FONT_STACK;
  if (label === "sf mono") return SF_MONO_PREVIEW_STACK;
  return formatCssFontFamilies(family) ?? "";
}

const FONT_PROBE_TEXT = "mmmmmmmmMMWli1O0@# fjord";
const PROBE_FONT_SIZE = 16;
let fontProbeContext: CanvasRenderingContext2D | null | undefined;

function getFontProbeContext(): CanvasRenderingContext2D | null {
  if (fontProbeContext === undefined) {
    fontProbeContext =
      typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  }
  return fontProbeContext;
}

function probeWidth(fontList: string, text = FONT_PROBE_TEXT): number | null {
  const context = getFontProbeContext();
  if (context === null) return null;
  context.font = `${PROBE_FONT_SIZE}px ${fontList}`;
  return context.measureText(text).width;
}

/** Probes canvas metrics because document.fonts.check() accepts uninstalled families. */
export function isFontFamilyAvailable(family: string): boolean {
  const families = formatCssFontFamilies(family);
  if (families === null) return false;
  if (/^(system-ui|sans-serif|serif|monospace|ui-monospace)$/i.test(families)) return true;
  try {
    for (const generic of ["monospace", "serif", "sans-serif"]) {
      const baseline = probeWidth(generic);
      const candidate = probeWidth(`${families}, ${generic}`);
      if (baseline === null || candidate === null) return false;
      if (candidate !== baseline) return true;
    }
    return false;
  } catch {
    return false;
  }
}

const MONOSPACE_PROBE_VARIANTS = ["normal 400", "normal 700", "italic 400", "italic 700"] as const;
const MONOSPACE_PROBE_GLYPHS = ["i", "M", "W", "0", "@", "#", ".", " "] as const;
const MONOSPACE_ADVANCE_TOLERANCE = 0.01;

function areFontAdvancesMonospace(advances: readonly number[]): boolean {
  const reference = advances[0];
  if (
    reference === undefined ||
    reference <= 0 ||
    advances.some((advance) => !Number.isFinite(advance) || advance <= 0)
  ) {
    return true;
  }
  return advances.every((advance) => Math.abs(advance - reference) < MONOSPACE_ADVANCE_TOLERANCE);
}

export function isMonospaceFamily(family: string): boolean {
  const families = formatCssFontFamilies(family);
  if (families === null) return true;
  try {
    const context = getFontProbeContext();
    if (context === null) return true;
    for (const variant of MONOSPACE_PROBE_VARIANTS) {
      context.font = `${variant} 32px ${families}, monospace`;
      const advances = MONOSPACE_PROBE_GLYPHS.map((glyph) => context.measureText(glyph).width);
      if (!areFontAdvancesMonospace(advances)) return false;
    }
    return true;
  } catch {
    return true;
  }
}

const SANS_GENERIC_CANDIDATES = [
  "Segoe UI",
  "Roboto",
  "Noto Sans",
  "Ubuntu",
  "Cantarell",
  "DejaVu Sans",
  "Liberation Sans",
  "Helvetica Neue",
  "Arial",
] as const;

const MONO_GENERIC_CANDIDATES = [
  "Fira Code",
  "Menlo",
  "Consolas",
  "Cascadia Mono",
  "DejaVu Sans Mono",
  "Ubuntu Mono",
  "Liberation Mono",
  "Noto Sans Mono",
  "Roboto Mono",
  "Monaco",
  "Courier New",
] as const;

const GENERIC_PROBE_TEXT = "RagIl10O@ fjord quiz";

// Canvas generic-family mappings can differ from CSS, so measure a hidden DOM span.
function measureDomProbeWidth(fontFamily: string): number | null {
  try {
    if (typeof document === "undefined" || !document.body) return null;
    const span = document.createElement("span");
    span.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;font-size:100px;";
    span.style.fontFamily = fontFamily;
    span.textContent = GENERIC_PROBE_TEXT;
    document.body.appendChild(span);
    const width = span.getBoundingClientRect().width;
    span.remove();
    return width > 0 ? width : null;
  } catch {
    return null;
  }
}

function widthsMatch(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.01;
}

function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || "");
}

function resolveGenericFamilyLabel(generic: string): string | null {
  const lower = generic.toLowerCase();
  if (lower === "serif") return null;
  const monoLike = lower === "ui-monospace" || lower === "monospace";
  const genericWidth = measureDomProbeWidth(generic);
  if (genericWidth === null) return null;
  for (const candidate of monoLike ? MONO_GENERIC_CANDIDATES : SANS_GENERIC_CANDIDATES) {
    if (!isFontFamilyAvailable(candidate)) continue;
    const candidateWidth = measureDomProbeWidth(`"${candidate}"`);
    if (candidateWidth !== null && widthsMatch(genericWidth, candidateWidth)) {
      return candidate;
    }
  }
  // Unnameable Apple faces need -apple-system metrics to distinguish the UI face from SF Mono.
  if (isApplePlatform()) {
    const systemWidth = measureDomProbeWidth("-apple-system");
    if (systemWidth !== null && widthsMatch(genericWidth, systemWidth)) return "SF Pro";
    return monoLike ? "SF Mono" : "SF Pro";
  }
  return null;
}

export function resolveDefaultFamilyLabel(stack: string): string | null {
  for (const raw of stack.split(",")) {
    const family = raw.trim().replace(/^(['"])(.*)\1$/, "$2");
    if (family.length === 0) continue;
    if (
      /^(system-ui|sans-serif|serif|monospace|ui-monospace|-apple-system|BlinkMacSystemFont)$/i.test(
        family,
      )
    ) {
      const resolved = resolveGenericFamilyLabel(family);
      if (resolved !== null) return resolved;
      continue;
    }
    if (isFontFamilyAvailable(family)) return family;
  }
  return null;
}

let installedFamiliesCache: InstalledFontFamiliesResult | null = null;

/** Call from a user gesture when browser permission is still in "prompt" state. */
export async function queryInstalledFontFamilies(): Promise<InstalledFontFamiliesResult> {
  if (installedFamiliesCache !== null) return installedFamiliesCache;
  const query =
    typeof window !== "undefined" ? (window as WindowWithLocalFonts).queryLocalFonts : undefined;
  if (typeof query !== "function") {
    installedFamiliesCache = { families: [], status: "unsupported" };
    return installedFamiliesCache;
  }
  try {
    const fonts = await query.call(window);
    const families = [...new Set(fonts.map((font) => font.family))]
      // Dot-prefixed macOS system UI faces often refuse to render in web content.
      .filter((family) => family.length > 0 && !family.startsWith("."))
      .sort((left, right) => left.localeCompare(right));
    // Denied access can return an empty list instead of throwing.
    if (families.length === 0) return { families: [], status: "denied" };
    installedFamiliesCache = { families, status: "granted" };
    return installedFamiliesCache;
  } catch {
    return { families: [], status: "denied" };
  }
}

function supportsFontEnumeration(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as WindowWithLocalFonts).queryLocalFonts === "function"
  );
}

let enumerationState: FontEnumerationState | null = null;
const enumerationListeners = new Set<() => void>();
let enumerationLoad: Promise<void> | null = null;
let grantedProbeStarted = false;

function getEnumerationState(): FontEnumerationState {
  if (enumerationState === null) {
    enumerationState = supportsFontEnumeration()
      ? { status: "unknown" }
      : { status: "unavailable" };
  }
  return enumerationState;
}

function notifyEnumerationListeners(): void {
  for (const listener of enumerationListeners) {
    listener();
  }
}

/** Query installed fonts; call from a user gesture when browser permission is not yet granted. */
export function discoverInstalledFonts(): void {
  const current = getEnumerationState();
  if (current.status !== "unknown" || enumerationLoad !== null) return;
  enumerationLoad = (async () => {
    const result = await queryInstalledFontFamilies();
    enumerationState =
      result.status === "granted"
        ? { status: "granted", families: result.families }
        : { status: "unavailable" };
    enumerationLoad = null;
    notifyEnumerationListeners();
  })();
}

/** Electron and previously granted browsers need no user gesture to enumerate fonts. */
function probeAlreadyGrantedPermission(): void {
  if (grantedProbeStarted || getEnumerationState().status !== "unknown") return;
  grantedProbeStarted = true;
  const permissions = typeof navigator !== "undefined" ? navigator.permissions : undefined;
  if (typeof permissions?.query !== "function") return;
  void (async () => {
    try {
      const status = await permissions.query({ name: "local-fonts" as PermissionName });
      if (status.state === "granted") discoverInstalledFonts();
    } catch {
      // Browser may not recognize "local-fonts" in Permissions API.
    }
  })();
}

function subscribeToEnumeration(listener: () => void): () => void {
  probeAlreadyGrantedPermission();
  enumerationListeners.add(listener);
  return () => {
    enumerationListeners.delete(listener);
  };
}

export function useFontEnumeration(): FontEnumerationState {
  return useSyncExternalStore(subscribeToEnumeration, getEnumerationState, getEnumerationState);
}

export function resetFontEnumerationForTests(): void {
  installedFamiliesCache = null;
  enumerationState = null;
  enumerationLoad = null;
  grantedProbeStarted = false;
  fontProbeContext = undefined;
  enumerationListeners.clear();
}
