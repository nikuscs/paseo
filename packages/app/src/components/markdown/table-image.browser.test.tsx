import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { EnrichedMarkdownText, preloadMarkdownParser } from "react-native-enriched-markdown";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ToastApi } from "@/components/toast-host";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { WEB_RENDERERS } from "./renderers.web";

// The fork's web tables carry a copy button, which reports through the toast API.
const toast: ToastApi = {
  show: () => () => {},
  copied: () => {},
  error: () => {},
};

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  await preloadMarkdownParser();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
});

const IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const TABLE = `| ![Header icon](${IMAGE}) | Detail |\n| --- | --- |\n| ![Cell icon](${IMAGE}) | one |`;

let pressed: string[] = [];

function recordPress({ altText }: { altText: string }) {
  pressed.push(altText);
}

async function renderAndPressImages(markdown: string, imageAlts: string[]) {
  pressed = [];
  flushSync(() => {
    root.render(
      <ToastApiProvider api={toast}>
        <EnrichedMarkdownText
          markdown={markdown}
          flavor="github"
          renderers={WEB_RENDERERS}
          onImagePress={recordPress}
        />
      </ToastApiProvider>,
    );
  });
  for (const alt of imageAlts) {
    let image: HTMLElement | null = null;
    await expect.poll(() => (image = container.querySelector(`img[alt="${alt}"]`))).not.toBeNull();
    image!.click();
  }
  return pressed;
}

describe("clicking an image in the web Markdown renderer", () => {
  it("opens an image outside a table", async () => {
    expect(await renderAndPressImages(`![Block](${IMAGE})`, ["Block"])).toEqual(["Block"]);
  });

  it("opens images in a table header and a table cell", async () => {
    expect(await renderAndPressImages(TABLE, ["Header icon", "Cell icon"])).toEqual([
      "Header icon",
      "Cell icon",
    ]);
  });
});
