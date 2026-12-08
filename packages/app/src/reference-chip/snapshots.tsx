import { makeImageFromView } from "@shopify/react-native-skia";
import { File, Paths } from "expo-file-system";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { ComposerBadgeSpec } from "@/composer/mentions";
import { decorateBadge } from "@/plugins/mentions";
import type { NativeBadgeImage } from "@/composer/input/native-document";
import { ReferenceChip } from "./chip";
import { ReferenceChipIcon } from "./icon";
import { SnapshotReadyContext } from "./image-preview";

/**
 * Snapshots of reference chips for native text, which lays images out inline but cannot host
 * views. The iOS composer captures whole chips (the same `ReferenceChip` web shows); native
 * markdown captures only the icon, since its link pill draws the label itself. Each one renders
 * offscreen and Skia captures it into a PNG in the cache folder. Snapshots are keyed by the
 * badge, the part and everything that changes how it looks (theme, font size and family), and
 * the image URI identifies the badge when the editor's HTML is parsed back.
 */

/** What a snapshot shows: the whole chip, or only its icon at `ICON_SNAPSHOT_SIZE`. */
export type SnapshotPart = "chip" | "icon";

/** Icons are captured large and scaled down by the text that shows them, so they stay sharp. */
const ICON_SNAPSHOT_SIZE = 32;

const imagesByKey = new Map<string, NativeBadgeImage>();
const badgesByUri = new Map<string, ComposerBadgeSpec>();
const pendingByKey = new Map<string, Promise<NativeBadgeImage>>();

function snapshotKey(look: string, part: SnapshotPart, source: ComposerBadgeSpec): string {
  // A plugin's icon is part of how the chip looks, so a change of decoration is a new snapshot.
  const badge = decorateBadge(source);
  return JSON.stringify([
    look,
    part,
    badge.kind,
    badge.label,
    badge.text,
    badge.provider,
    badge.serverId,
    badge.profileIcon,
    badge.profileColor,
    badge.projectRootPath,
    badge.customIcon,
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
  part: SnapshotPart;
  badge: ComposerBadgeSpec;
  resolve: (image: NativeBadgeImage) => void;
  reject: (error: unknown) => void;
}

const SNAPSHOT_IMAGE_WAIT_TIMEOUT_MS = 500;

function SnapshotView({
  request,
  onDone,
}: {
  request: SnapshotRequest;
  onDone: (key: string) => void;
}) {
  const ref = useRef<View>(null);
  const startedRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const pendingCountRef = useRef(0);
  const readyResolversRef = useRef<Array<() => void>>([]);
  const snapshotChannel = useMemo(
    () => ({
      register() {
        pendingCountRef.current += 1;
        let released = false;
        return () => {
          if (released) return;
          released = true;
          pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
          if (pendingCountRef.current === 0) {
            const resolvers = readyResolversRef.current.splice(0);
            for (const resolve of resolvers) resolve();
          }
        };
      },
    }),
    [],
  );

  const waitForReady = useCallback(async () => {
    if (pendingCountRef.current === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        timer = setTimeout(done, SNAPSHOT_IMAGE_WAIT_TIMEOUT_MS);
        readyResolversRef.current.push(done);
      });
    } finally {
      clearTimeout(timer);
    }
  }, []);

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
          await waitForReady();
          await nextFrame();
          // The chip can unmount while we wait (a theme or font change re-keys every snapshot,
          // as when the plugin theme lands at launch). Skia would then hand native a dead view
          // tag, and React Native aborts the app with RCTFatal instead of throwing to us.
          if (!mountedRef.current || !ref.current) {
            throw new Error("Reference chip unmounted before its snapshot");
          }
          const image = await makeImageFromView(ref);
          if (!image) throw new Error("Reference chip snapshot returned no image");
          const file = new File(Paths.cache, `reference-chip-${hashKey(request.key)}.png`);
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
    [onDone, request, waitForReady],
  );
  return (
    <SnapshotReadyContext.Provider value={snapshotChannel}>
      <View onLayout={handleLayout} collapsable={false}>
        <View ref={ref} collapsable={false} style={styles.capture}>
          {request.part === "icon" ? (
            <ReferenceChipIcon badge={decorateBadge(request.badge)} size={ICON_SNAPSHOT_SIZE} />
          ) : (
            <ReferenceChip badge={request.badge} />
          )}
        </View>
      </View>
    </SnapshotReadyContext.Provider>
  );
}

interface BadgeSnapshots {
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

/** `look` names everything that changes how a chip renders; a new look takes new snapshots. */
export function useBadgeSnapshots(look: string, part: SnapshotPart = "chip"): BadgeSnapshots {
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
      badges.filter((badge) => !imagesByKey.has(snapshotKey(look, part, badge))),
    [look, part],
  );

  const ensure = useCallback(
    async (badges: readonly ComposerBadgeSpec[]) => {
      await Promise.all(
        badges.map((badge) => {
          const key = snapshotKey(look, part, badge);
          const cached = imagesByKey.get(key);
          if (cached) return cached;
          let pending = pendingByKey.get(key);
          if (!pending) {
            pending = new Promise<NativeBadgeImage>((resolve, reject) => {
              const request: SnapshotRequest = { key, part, badge, resolve, reject };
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
    [look, part],
  );

  const image = useCallback(
    (badge: ComposerBadgeSpec) => {
      const cached = imagesByKey.get(snapshotKey(look, part, badge));
      if (!cached) throw new Error(`No snapshot for reference chip ${badge.text}`);
      return cached;
    },
    [look, part],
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
        <SnapshotView key={request.key} request={request} onDone={removeRequest} />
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
  capture: {
    alignSelf: "flex-start",
  },
});
