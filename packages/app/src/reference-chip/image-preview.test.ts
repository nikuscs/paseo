import { describe, expect, it } from "vitest";
import { imageAttachmentBadge } from "@/composer/mentions";
import {
  buildImageReferenceMap,
  forgetImageAttachmentMetadata,
  getRememberedImageAttachmentMetadata,
  rememberImageAttachmentMetadata,
} from "./image-preview";

describe("buildImageReferenceMap", () => {
  it("pairs multiple screenshots sharing the same filename in document order after daemon upload", () => {
    const localFirst = imageAttachmentBadge({
      id: "local-1",
      fileName: "image.png",
      mimeType: "image/png",
    });
    const localSecond = imageAttachmentBadge({
      id: "local-2",
      fileName: "image.png",
      mimeType: "image/png",
    });
    const message = `before ${localFirst.text} after ${localSecond.text}`;

    const daemonImages = [
      { id: "daemon-aaa", fileName: "image.png", mimeType: "image/png" },
      { id: "daemon-bbb", fileName: "image.png", mimeType: "image/png" },
    ];

    const map = buildImageReferenceMap(message, daemonImages);
    expect(map.get("local-1")?.id).toBe("daemon-aaa");
    expect(map.get("local-2")?.id).toBe("daemon-bbb");
  });

  it("prefers exact id matches and handles filenames with brackets or pipes", () => {
    const bracketBadge = imageAttachmentBadge({
      id: "local-bracket",
      fileName: "CleanShot [final] | 2.png",
      mimeType: "image/png",
    });
    const exactBadge = imageAttachmentBadge({
      id: "same-id",
      fileName: "image.png",
      mimeType: "image/png",
    });
    const message = `${bracketBadge.text} and ${exactBadge.text}`;

    const images = [
      { id: "daemon-1", fileName: "CleanShot [final] | 2.png", mimeType: "image/png" },
      { id: "other-id", fileName: "image.png", mimeType: "image/png" },
      { id: "same-id", fileName: "image.png", mimeType: "image/png" },
    ];

    const map = buildImageReferenceMap(message, images);
    expect(map.get("local-bracket")?.id).toBe("daemon-1");
    expect(map.get("same-id")?.id).toBe("same-id");
  });
});

describe("remembered image metadata cache", () => {
  it("remembers and forgets local attachment metadata by id", () => {
    const metadata = {
      id: "att-cache-test",
      mimeType: "image/png",
      storageType: "web-indexeddb" as const,
      storageKey: "att-cache-test",
      fileName: "shot.png",
      byteSize: 12,
      createdAt: 1,
    };
    rememberImageAttachmentMetadata(metadata);
    expect(getRememberedImageAttachmentMetadata("att-cache-test")).toEqual(metadata);

    forgetImageAttachmentMetadata("att-cache-test");
    expect(getRememberedImageAttachmentMetadata("att-cache-test")).toBeNull();
  });
});
