import { makeImageFromView } from "@shopify/react-native-skia";
import { File, Paths } from "expo-file-system";
import { useCallback, useRef, useState, type ReactElement } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { ComposerBadgePill } from "@/composer/badge-pill";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import type { NativeBadgeImage } from "./native-composer-document";

/**
 * Snapshots of composer badges for the native rich input, which lays images out inline but
 * cannot host views. Each badge renders offscreen as the same `ComposerBadgePill` web shows,
 * and Skia captures it into a PNG in the cache folder. Snapshots are keyed by theme and badge,
 * and the image URI identifies the badge when the editor's HTML is parsed back.
 */

const imagesByKey = new Map<string, NativeBadgeImage>();
const badgesByUri = new Map<string, ComposerBadgeSpec>();
const pendingByKey = new Map<string, Promise<NativeBadgeImage>>();

function snapshotKey(theme: string, badge: ComposerBadgeSpec): string {
  return JSON.stringify([
    theme,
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
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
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
  /** Resolves once every badge has a snapshot for the current theme. */
  ensure(badges: readonly ComposerBadgeSpec[]): Promise<void>;
  /** The snapshot of a badge `ensure` resolved for. */
  image(badge: ComposerBadgeSpec): NativeBadgeImage;
}

/** The badge an image in the editor's HTML is a snapshot of. */
export function badgeForSnapshot(uri: string): ComposerBadgeSpec | undefined {
  return badgesByUri.get(uri);
}

export function useBadgeSnapshots(theme: string): BadgeSnapshots {
  const [requests, setRequests] = useState<readonly SnapshotRequest[]>([]);

  const ensure = useCallback(
    async (badges: readonly ComposerBadgeSpec[]) => {
      await Promise.all(
        badges.map((badge) => {
          const key = snapshotKey(theme, badge);
          const cached = imagesByKey.get(key);
          if (cached) return cached;
          let pending = pendingByKey.get(key);
          if (!pending) {
            pending = new Promise<NativeBadgeImage>((resolve, reject) => {
              setRequests((current) => [...current, { key, badge, resolve, reject }]);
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
    [theme],
  );

  const image = useCallback(
    (badge: ComposerBadgeSpec) => {
      const cached = imagesByKey.get(snapshotKey(theme, badge));
      if (!cached) throw new Error(`No snapshot for composer badge ${badge.text}`);
      return cached;
    },
    [theme],
  );

  const removeRequest = useCallback((key: string) => {
    setRequests((current) => current.filter((request) => request.key !== key));
  }, []);

  const renderer = (
    <View pointerEvents="none" style={styles.offscreen} accessibilityElementsHidden>
      {requests.map((request) => (
        <SnapshotPill key={request.key} request={request} onDone={removeRequest} />
      ))}
    </View>
  );

  return { renderer, ensure, image };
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
