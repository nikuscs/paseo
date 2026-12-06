/**
 * How much vertical room a sidebar project or workspace row takes.
 *
 * A density rather than a row item: it changes the geometry of every row at once instead of
 * adding or removing a fact from one, so it cannot live in the `sidebarRowItems` record.
 */

export const SIDEBAR_ROW_DENSITIES = ["comfortable", "compact", "dense"] as const;

export type SidebarRowDensity = (typeof SIDEBAR_ROW_DENSITIES)[number];

export const DEFAULT_SIDEBAR_ROW_DENSITY: SidebarRowDensity = "comfortable";
