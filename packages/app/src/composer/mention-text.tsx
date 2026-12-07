import { memo, useMemo, type ReactNode } from "react";
import { Platform, type StyleProp, type TextStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAgentSkillNames } from "@/agent-commands";
import { AppearanceText } from "@/appearance/text";
import { badgeMemory } from "@/composer/input/badge-memory";
import { isWeb } from "@/constants/platform";
import { composerLineHeight, ReferenceChip, ReferenceChipMenu } from "@/reference-chip";
import {
  badgeSpecFromTag,
  parseMentionSegments,
  type ComposerBadgeSpec,
  type MentionSegment,
} from "@/composer/mentions";

function sentBadge(
  segment: Exclude<MentionSegment, { type: "text" }>,
  serverId: string | undefined,
  knownBadges: ReadonlyMap<string, ComposerBadgeSpec>,
): ComposerBadgeSpec {
  let spec: ComposerBadgeSpec;
  if (segment.type === "skill") spec = { kind: "skill", label: segment.name, text: segment.raw };
  else if (segment.type === "badge") spec = { ...segment.badge };
  // A tag says only its kind, ref and name: the composer remembers a profile's icon and colour.
  else spec = { ...(knownBadges.get(segment.raw) ?? badgeSpecFromTag(segment)) };
  if (serverId) spec.serverId = serverId;
  return spec;
}

const NO_SKILLS: ReadonlySet<string> = new Set();
const sentBadgesBySkills = new WeakMap<
  ReadonlySet<string>,
  {
    remembered: ReadonlyMap<string, ComposerBadgeSpec>;
    known: ReadonlyMap<string, ComposerBadgeSpec>;
  }
>();

/**
 * The badges every message of a chat is read with: its skills, then what the composer remembers
 * (it knows a command from a skill, and files). Built again only when the skills change or the
 * memory learns a badge, which replaces its map.
 */
function sentMessageBadges(
  skillNames: ReadonlySet<string> | null,
  remembered: ReadonlyMap<string, ComposerBadgeSpec>,
): ReadonlyMap<string, ComposerBadgeSpec> {
  const skills = skillNames ?? NO_SKILLS;
  const cached = sentBadgesBySkills.get(skills);
  if (cached?.remembered === remembered) return cached.known;
  const known = new Map<string, ComposerBadgeSpec>();
  for (const name of skills)
    known.set(`/${name}`, { kind: "skill", label: name, text: `/${name}` });
  for (const [badgeText, badge] of remembered) known.set(badgeText, badge);
  sentBadgesBySkills.set(skills, { remembered, known });
  return known;
}

function inlineBadgeStyle() {
  if (Platform.OS === "ios") return styles.iosInlineBadge;
  if (isWeb) return styles.webInlineBadge;
  return undefined;
}

/**
 * A sent message with its tags drawn as the same badges the composer shows. The text stays the
 * message: copying it copies what the agent received.
 */
export const MentionText = memo(function MentionText({
  text,
  serverId,
  style,
  dataSet,
}: {
  text: string;
  /** Without a host, agent and project badges fall back to plain icons. */
  serverId?: string;
  style: StyleProp<TextStyle>;
  dataSet?: Record<string, string>;
}) {
  const knownBadges = sentMessageBadges(useAgentSkillNames(), badgeMemory.badges);
  const segments = useMemo(() => parseMentionSegments(text, knownBadges), [text, knownBadges]);
  // Keys are text offsets: stable for a sent message and unique per segment.
  let offset = 0;
  const children: ReactNode[] = segments.map((segment) => {
    const key = String(offset);
    if (segment.type === "text") {
      offset += segment.text.length;
      return segment.text;
    }
    offset += segment.raw.length;
    return (
      <ReferenceChip
        key={key}
        badge={sentBadge(segment, serverId, knownBadges)}
        style={inlineBadgeStyle()}
      />
    );
  });
  // Screen readers read each badge by its name, as the message shows it.
  const accessibilityLabel = segments
    .map((segment) => {
      if (segment.type === "text") return segment.text;
      return segment.type === "badge" ? segment.badge.label : segment.name;
    })
    .join("");
  return (
    <ReferenceChipMenu>
      <AppearanceText
        selectable
        style={style}
        dataSet={dataSet}
        accessibilityLabel={accessibilityLabel}
      >
        {children}
      </AppearanceText>
    </ReferenceChipMenu>
  );
});

// Where text visually centers above its baseline: half of the system font's ascender plus
// (negative) descender.
const GLYPH_CENTER_EM = 0.355;

const styles = StyleSheet.create((theme) => ({
  // React Native on iOS stands an inline view on the text baseline (RCTTextLayoutManager), which
  // lifts the badge above the words and clips its bottom edge. Lower it to center on the glyphs,
  // as the composer's badges do.
  iosInlineBadge: {
    transform: [
      {
        translateY: (composerLineHeight(theme) - 2) / 2 - theme.fontSize.content * GLYPH_CENTER_EM,
      },
    ],
  },
  // The web composer's badge alignment (`.paseo-composer-badge-wrapper`): a baseline-aligned
  // badge sits at a height set by its icon, so lettered and drawn icons would not line up.
  webInlineBadge: {
    verticalAlign: "top",
    marginTop: 1,
  },
}));
