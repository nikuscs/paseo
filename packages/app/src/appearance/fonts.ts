export interface InstalledFontFamiliesResult {
  readonly families: readonly string[];
  readonly status: "granted" | "denied" | "unsupported";
}

export type FontEnumerationState =
  | { readonly status: "unknown" }
  | { readonly status: "granted"; readonly families: readonly string[] }
  | { readonly status: "unavailable" };

const UNAVAILABLE_STATE: FontEnumerationState = { status: "unavailable" };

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

export function displayFontFamily(family: string): string {
  return formatCssFontFamilies(family) ?? "";
}

export function isFontFamilyAvailable(_family: string): boolean {
  return true;
}

export function isMonospaceFamily(_family: string): boolean {
  return true;
}

export function resolveDefaultFamilyLabel(_stack: string): string | null {
  return null;
}

export function queryInstalledFontFamilies(): Promise<InstalledFontFamiliesResult> {
  return Promise.resolve({ families: [], status: "unsupported" });
}

export function discoverInstalledFonts(): void {
  // Local font enumeration is only available on web/Electron.
}

export function useFontEnumeration(): FontEnumerationState {
  return UNAVAILABLE_STATE;
}

export function resetFontEnumerationForTests(): void {
  // No-op on native.
}
