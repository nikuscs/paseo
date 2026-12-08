import type { CSSProperties } from "react";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import { useDecoratedBadge } from "@/plugins/mentions";
import { ICON_SIZE } from "@/styles/theme";
import { ReferenceChipIcon } from "./icon";

/*
 * A reference chip inside a reply's prose on web. Spans, not Views: the library renders
 * paragraphs as <p>, which cannot hold a <div>, so nothing here goes through `withUnistyles`.
 * It reads as the words around it, tinted by its kind, with its icon in front; the link around
 * it owns hover, the tooltip and the menu.
 */

// The ink comes from the link around it: `markdown/styles.ts` gives each kind's links its
// colour through `linkVariants`, which the library applies to the anchor.
const CHIP_STYLE: CSSProperties = { whiteSpace: "nowrap", fontWeight: 500 };
const ICON_STYLE: CSSProperties = {
  display: "inline-flex",
  verticalAlign: "-0.15em",
  marginInlineEnd: "0.25em",
};

export function InlineReferenceChip({ badge: sourceBadge }: { badge: ComposerBadgeSpec }) {
  const badge = useDecoratedBadge(sourceBadge);
  return (
    <span data-reference-chip={badge.kind} style={CHIP_STYLE}>
      <span style={ICON_STYLE}>
        <ReferenceChipIcon badge={badge} size={ICON_SIZE.sm} color="currentColor" />
      </span>
      {badge.label}
    </span>
  );
}
