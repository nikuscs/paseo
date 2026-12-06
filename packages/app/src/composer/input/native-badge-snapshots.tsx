import { makeImageFromView } from "@shopify/react-native-skia";
import { File, Paths } from "expo-file-system";
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { ComposerBadgePill } from "@/composer/badge-pill";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import type { NativeBadgeImage } from "./native-composer-document";

/**
 * Snapshots of composer badges for the native rich input, which lays images out inline but
 * cannot host views. Each badge renders offscreen as the same `ComposerBadgePill` web shows,
 * and Skia captures it into a PNG in the cache folder. Snapshots are keyed by the badge and by
 * everything that changes how a pill looks (theme, font size and family), and the image URI
 * identifies the badge when the editor's HTML is parsed back.
 */

const imagesByKey = new Map<string, NativeBadgeImage>();
const badgesByUri = new Map<string, ComposerBadgeSpec>();
const pendingByKey = new Map<string, Promise<NativeBadgeImage>>();

function snapshotKey(look: string, badge: ComposerBadgeSpec): string {
  return JSON.stringify([
    look,
    badge.kind,
    badge.label,
    badge.text,
    badge.provider,
    badge.serverId,
    badge.profileIcon,
    badge.profileColor,
    badge.projectRootPath,
  ]);
}

// FNV-1a: a stable file name per key.
function hashKey(key: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

interface SnapshotRequest {
  key: string;
  badge: ComposerBadgeSpec;
  resolve: (image: NativeBadgeImage) => void;
  reject: (error: unknown) => void;
}

function SnapshotPill({
  request,
  onDone,
}: {
  request: SnapshotRequest;
  onDone: (key: string) => void;
}) {
  const ref = useRef<View>(null);
  const startedRef = useRef(false);
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      // One capture per request, once the pill has a size.
      if (startedRef.current || width <= 0 || height <= 0) return;
      startedRef.current = true;
      void (async () => {
        try {
          // Two frames let icons that resolve after mount (provider marks, project icons) paint.
          await nextFrame();
          await nextFrame();
          const image = await makeImageFromView(ref);
          if (!image) throw new Error("Composer badge snapshot returned no image");
          const file = new File(Paths.cache, `composer-badge-${hashKey(request.key)}.png`);
          file.write(image.encodeToBytes());
          // The native input sizes images in whole points.
          request.resolve({ uri: file.uri, width: Math.ceil(width), height: Math.round(height) });
        } catch (error) {
          request.reject(error);
        } finally {
          onDone(request.key);
        }
      })();
    },
    [onDone, request],
  );
  return (
    <View onLayout={handleLayout} collapsable={false}>
      <ComposerBadgePill ref={ref} badge={request.badge} />
    </View>
  );
}

export interface BadgeSnapshots {
  /** Mount once inside the editor; it hosts the offscreen pills while they are captured. */
  renderer: ReactElement;
  /** The badges that have no snapshot for the current look yet. */
  missing(badges: readonly ComposerBadgeSpec[]): ComposerBadgeSpec[];
  /** Resolves once every badge has a snapshot; rejects if a capture fails or the editor unmounts. */
  ensure(badges: readonly ComposerBadgeSpec[]): Promise<void>;
  /** The snapshot of a badge `missing` no longer lists. */
  image(badge: ComposerBadgeSpec): NativeBadgeImage;
}

/** The badge an image in the editor's HTML is a snapshot of. */
export function badgeForSnapshot(uri: string): ComposerBadgeSpec | undefined {
  return badgesByUri.get(uri);
}

/** `look` names everything that changes how a pill renders; a new look takes new snapshots. */
export function useBadgeSnapshots(look: string): BadgeSnapshots {
  const [requests, setRequests] = useState<readonly SnapshotRequest[]>([]);
  // Captures this editor hosts. They can't finish once it unmounts, so they fail then instead of
  // leaving a pending snapshot that every later editor would wait on.
  const ownRequestsRef = useRef(new Set<SnapshotRequest>());
  useEffect(() => {
    const ownRequests = ownRequestsRef.current;
    return () => {
      for (const request of ownRequests) request.reject(new Error("Composer editor unmounted"));
      ownRequests.clear();
    };
  }, []);

  const missing = useCallback(
    (badges: readonly ComposerBadgeSpec[]) =>
      badges.filter((badge) => !imagesByKey.has(snapshotKey(look, badge))),
    [look],
  );

  const ensure = useCallback(
    async (badges: readonly ComposerBadgeSpec[]) => {
      await Promise.all(
        badges.map((badge) => {
          const key = snapshotKey(look, badge);
          const cached = imagesByKey.get(key);
          if (cached) return cached;
          let pending = pendingByKey.get(key);
          if (!pending) {
            pending = new Promise<NativeBadgeImage>((resolve, reject) => {
              const request: SnapshotRequest = { key, badge, resolve, reject };
              ownRequestsRef.current.add(request);
              setRequests((current) => [...current, request]);
            }).then(
              (image) => {
                imagesByKey.set(key, image);
                badgesByUri.set(image.uri, badge);
                pendingByKey.delete(key);
                return image;
              },
              (error: unknown) => {
                pendingByKey.delete(key);
                throw error;
              },
            );
            pendingByKey.set(key, pending);
          }
          return pending;
        }),
      );
    },
    [look],
  );

  const image = useCallback(
    (badge: ComposerBadgeSpec) => {
      const cached = imagesByKey.get(snapshotKey(look, badge));
      if (!cached) throw new Error(`No snapshot for composer badge ${badge.text}`);
      return cached;
    },
    [look],
  );

  const removeRequest = useCallback((key: string) => {
    for (const request of ownRequestsRef.current) {
      if (request.key === key) ownRequestsRef.current.delete(request);
    }
    setRequests((current) => current.filter((request) => request.key !== key));
  }, []);

  const renderer = (
    <View pointerEvents="none" style={styles.offscreen} accessibilityElementsHidden>
      {requests.map((request) => (
        <SnapshotPill key={request.key} request={request} onDone={removeRequest} />
      ))}
    </View>
  );

  return { renderer, missing, ensure, image };
}

const styles = StyleSheet.create({
  // Laid out and drawn, but outside the screen, so capture sees the pill and the user doesn't.
  offscreen: {
    position: "absolute",
    top: 0,
    left: -10000,
    alignItems: "flex-start",
  },
});
