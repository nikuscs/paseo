import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Image, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ImageIcon from "lucide-react-native/icons/image";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AttachmentMetadata } from "@/attachments/types";
import { useAttachmentPreviewUrl } from "@/attachments/use-attachment-preview-url";
import { useDaemonUploadedImage } from "@/attachments/use-daemon-uploaded-image";
import {
  resolveImageBadgeLabel,
  splitMentionTags,
  type ComposerBadgeSpec,
} from "@/composer/mentions";
import type { Theme } from "@/styles/theme";
import type { DaemonUploadedImageAttachment, UserMessageImageAttachment } from "@/types/stream";

/*
 * Tiny inline image preview for `kind === "image"` reference chips. Surfaces that own image
 * attachments (the composer and sent user messages) provide an `ImageReferenceProvider` so chips
 * resolve local or daemon-uploaded thumbnails, falling back to a module cache (for the first
 * frame after paste) and finally a plain image glyph when bytes are unavailable.
 */

export type ImageReferenceSource =
  | { kind: "local"; metadata: AttachmentMetadata }
  | {
      kind: "daemon";
      image: DaemonUploadedImageAttachment;
      client?: Pick<DaemonClient, "readFile"> | null;
      serverId?: string;
    };

export type ResolveImageReference = (input: {
  ref: string;
  label: string;
}) => ImageReferenceSource | null;

const MAX_REMEMBERED_IMAGE_METADATA = 200;
const rememberedImages = new Map<string, AttachmentMetadata>();

/** Keeps freshly pasted/attached image metadata reachable on the first synchronous frame. */
export function rememberImageAttachmentMetadata(metadata: AttachmentMetadata): void {
  rememberedImages.delete(metadata.id);
  rememberedImages.set(metadata.id, metadata);
  if (rememberedImages.size > MAX_REMEMBERED_IMAGE_METADATA) {
    const oldest = rememberedImages.keys().next().value;
    if (oldest !== undefined) rememberedImages.delete(oldest);
  }
}

export function getRememberedImageAttachmentMetadata(id: string): AttachmentMetadata | null {
  return rememberedImages.get(id) ?? null;
}

/** Drops cached metadata when an image attachment is deleted from the composer. */
export function forgetImageAttachmentMetadata(id: string): void {
  rememberedImages.delete(id);
}

const ImageReferenceContext = createContext<ResolveImageReference | null>(null);

export function ImageReferenceProvider({
  resolve,
  children,
}: {
  resolve: ResolveImageReference;
  children: ReactNode;
}) {
  return (
    <ImageReferenceContext.Provider value={resolve}>{children}</ImageReferenceContext.Provider>
  );
}

/**
 * Snapshot readiness signal for offscreen iOS Skia captures. When mounted inside `SnapshotView`,
 * an image thumbnail notifies its host once its pixels have painted (or failed) so the capture
 * includes the preview instead of a blank box.
 */
interface SnapshotReadyChannel {
  register(): () => void;
}

export const SnapshotReadyContext = createContext<SnapshotReadyChannel | null>(null);

/**
 * Pairs each unique `[[image:ref|label]]` tag in `text` with its backing image attachment.
 * Matches exact attachment IDs first, then pairs remaining tags with unclaimed images in order
 * by normalized filename so multiple pasted screenshots named `image.png` each keep their own
 * thumbnail after daemon upload or reload.
 */
export function buildImageReferenceMap<
  T extends { id: string; fileName?: string | null; mimeType?: string | null },
>(text: string, images: readonly T[]): Map<string, T> {
  const result = new Map<string, T>();
  if (images.length === 0) return result;

  const tags: Array<{ ref: string; label: string }> = [];
  const seenRefs = new Set<string>();
  for (const segment of splitMentionTags(text)) {
    if (segment.type !== "tag" || segment.kind !== "image" || seenRefs.has(segment.ref)) continue;
    seenRefs.add(segment.ref);
    tags.push({ ref: segment.ref, label: segment.name });
  }
  if (tags.length === 0) return result;

  const claimed = new Set<number>();
  const unmatched: Array<{ ref: string; label: string }> = [];

  for (const tag of tags) {
    const exactIndex = images.findIndex(
      (candidate, index) => !claimed.has(index) && candidate.id === tag.ref,
    );
    if (exactIndex >= 0) {
      claimed.add(exactIndex);
      result.set(tag.ref, images[exactIndex]!);
    } else {
      unmatched.push(tag);
    }
  }

  for (const tag of unmatched) {
    const labelIndex = images.findIndex(
      (candidate, index) => !claimed.has(index) && resolveImageBadgeLabel(candidate) === tag.label,
    );
    if (labelIndex >= 0) {
      claimed.add(labelIndex);
      result.set(tag.ref, images[labelIndex]!);
    }
  }

  return result;
}

/** Converts a matched `UserMessageImageAttachment` into an `ImageReferenceSource`. */
export function toUserMessageImageReferenceSource(input: {
  image: UserMessageImageAttachment | undefined;
  client?: Pick<DaemonClient, "readFile"> | null;
  serverId?: string;
}): ImageReferenceSource | null {
  const { image, client, serverId } = input;
  if (!image) return null;
  if (image.storageType === "daemon-upload") {
    return { kind: "daemon", image, client, serverId };
  }
  return { kind: "local", metadata: image };
}

const FallbackImageGlyph = withUnistyles(ImageIcon, (theme: Theme) => ({
  color: theme.colors.chip.file,
}));

function badgeImageRef(badge: ComposerBadgeSpec): string | null {
  const segment = splitMentionTags(badge.text)[0];
  return segment?.type === "tag" && segment.kind === "image" ? segment.ref : null;
}

function LocalImageThumbnail({ metadata, size }: { metadata: AttachmentMetadata; size: number }) {
  const preview = useAttachmentPreviewUrl(metadata);
  const uri = preview.status === "ready" ? preview.url : null;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const snapshotChannel = useContext(SnapshotReadyContext);

  const isSettled =
    preview.status === "failed" || (uri !== null && (loadedUri === uri || failedUri === uri));

  useEffect(() => {
    if (!snapshotChannel || isSettled) return;
    return snapshotChannel.register();
  }, [isSettled, snapshotChannel]);

  const source = useMemo(() => (uri && failedUri !== uri ? { uri } : null), [failedUri, uri]);
  const handleLoadEnd = useCallback(() => setLoadedUri(uri), [uri]);
  const handleError = useCallback(() => setFailedUri(uri), [uri]);
  const frameStyle = useMemo(() => [styles.frame, { width: size, height: size }], [size]);

  if (!source) {
    return <FallbackImageGlyph size={size} />;
  }

  return (
    <View style={frameStyle}>
      <Image
        source={source}
        resizeMode="cover"
        style={styles.image}
        testID="composer-badge-image-preview"
        onLoadEnd={handleLoadEnd}
        onError={handleError}
      />
    </View>
  );
}

function DaemonImageThumbnail({
  image,
  client,
  serverId,
  size,
}: {
  image: DaemonUploadedImageAttachment;
  client?: Pick<DaemonClient, "readFile"> | null;
  serverId?: string;
  size: number;
}) {
  const metadata = useDaemonUploadedImage({ image, client, serverId });
  if (!metadata) {
    return <FallbackImageGlyph size={size} />;
  }
  return <LocalImageThumbnail metadata={metadata} size={size} />;
}

/**
 * Tiny rounded preview thumbnail for an inline image reference chip, falling back to a plain
 * image icon while bytes load or when no attachment backs the reference.
 */
export function ImageChipThumbnail({ badge, size }: { badge: ComposerBadgeSpec; size: number }) {
  const resolve = useContext(ImageReferenceContext);
  const ref = badgeImageRef(badge);
  const resolved = ref ? (resolve?.({ ref, label: badge.label }) ?? null) : null;
  const fallbackLocal = !resolved && ref ? getRememberedImageAttachmentMetadata(ref) : null;

  if (resolved?.kind === "local") {
    return <LocalImageThumbnail metadata={resolved.metadata} size={size} />;
  }
  if (resolved?.kind === "daemon") {
    return (
      <DaemonImageThumbnail
        image={resolved.image}
        client={resolved.client}
        serverId={resolved.serverId}
        size={size}
      />
    );
  }
  if (fallbackLocal) {
    return <LocalImageThumbnail metadata={fallbackLocal} size={size} />;
  }
  return <FallbackImageGlyph size={size} />;
}

const styles = StyleSheet.create((theme) => ({
  frame: {
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: theme.colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  image: {
    width: "100%",
    height: "100%",
  },
}));
