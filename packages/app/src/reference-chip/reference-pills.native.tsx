import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { LinkPillContent } from "react-native-enriched-markdown";
import { withUnistyles } from "react-native-unistyles";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import { decorateBadge, useMentionRevision } from "@/plugins/mentions";
import type { Theme } from "@/styles/theme";
import { describeLinkReference } from "./describe";
import { collectMarkdownLinks } from "./markdown-links";
import type { ReferencePillsProps } from "./reference-pills";
import { useBadgeSnapshots } from "./snapshots";

/*
 * Reference chips in a native reply. The library draws each link as a pill (its colour comes
 * from the kind's `linkVariants` entry in `markdown/styles.ts`); this gives every pill its label
 * and an icon, snapshotted from the same `ReferenceChipIcon` web shows. A pill shows its words
 * until its icon's snapshot lands.
 */

function ReferencePillsView({
  markdown,
  linkRecognition,
  references,
  children,
  look,
}: ReferencePillsProps & { look: string }): ReactElement {
  const mentionRevision = useMentionRevision();
  const chips = useMemo(() => {
    if (!references) return [];
    const found: { url: string; badge: ComposerBadgeSpec }[] = [];
    for (const link of collectMarkdownLinks(markdown, linkRecognition)) {
      const badge = describeLinkReference({ ...link, ...references });
      // Plugin icons ride on the badge, so the icon snapshot re-captures when they change.
      if (badge) found.push({ url: link.url, badge: decorateBadge(badge) });
    }
    return found;
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the revision is the cache key
  }, [markdown, linkRecognition, references, mentionRevision]);

  const snapshots = useBadgeSnapshots(look, "icon");
  const { missing, ensure, image } = snapshots;
  const badges = useMemo(() => chips.map((chip) => chip.badge), [chips]);
  // Store captured icon URIs in state keyed by `look`: React Compiler memoizes render output
  // and cannot observe mutations in the module-level snapshot cache.
  const [captured, setCaptured] = useState<{
    look: string;
    uris: Readonly<Record<string, string>>;
  }>({ look, uris: {} });

  useEffect(() => {
    const pending = missing(badges);
    if (pending.length === 0) return;
    let live = true;
    void (async () => {
      try {
        await ensure(pending);
      } catch {
        return;
      }
      if (!live) return;
      const uris: Record<string, string> = {};
      for (const { url, badge } of chips) {
        if (missing([badge]).length === 0) uris[url] = image(badge).uri;
      }
      setCaptured({ look, uris });
    })();
    return () => {
      live = false;
    };
  }, [chips, badges, look, missing, ensure, image]);

  const pills = useMemo(() => {
    if (chips.length === 0) return undefined;
    const uris = captured.look === look ? captured.uris : undefined;
    const result: Record<string, LinkPillContent> = {};
    for (const { url, badge } of chips) {
      const iconUri = uris?.[url] ?? (missing([badge]).length === 0 ? image(badge).uri : undefined);
      result[url] = iconUri ? { label: badge.label, iconUri } : { label: badge.label };
    }
    return result;
  }, [chips, captured, look, missing, image]);

  return (
    <>
      {children(pills)}
      {snapshots.renderer}
    </>
  );
}

export const ReferencePills = withUnistyles(ReferencePillsView, (theme: Theme, rt) => ({
  look: JSON.stringify([rt.themeName, theme.colors.chip.file]),
}));
