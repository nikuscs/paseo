// Marker for code / diff / monospace surfaces. On web, the app-wide interface-font
// rule (see appearance/apply-root-font.web.ts) targets app and overlay roots while
// excluding `[data-pmono]` subtrees, so tagging a code container with this dataSet
// keeps its monospace font. On native it renders nothing and is harmless. Use a
// shared stable reference so it doesn't trip the react-perf "new object as prop" rule.
export const CODE_SURFACE_DATASET = { pmono: "" } as const;

// Marker for individual font-preview rows (e.g. inside the Appearance font picker)
// so each row renders in its own font family instead of the global UI font override.
export const FONT_PREVIEW_DATASET = { pfontPreview: "" } as const;
