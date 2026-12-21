// Fork-owned: the composer frame keeps its soft rest border on focus and hover. Upstream dropped
// this check with composer-focus.spec.ts; the fork's frame styling is its own, so the test stays.
import { expect, test, type Page } from "../support/fixtures";
import {
  blurComposerInput,
  composerLocator,
  expectComposerFocused,
  expectComposerVisible,
} from "../support/helpers/composer";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

/** The composer frame's border colour once its border-color transition has finished. */
async function readSettledFrameBorder(page: Page): Promise<string> {
  return composerLocator(page).evaluate(async (input) => {
    let frame = input.parentElement;
    while (frame && parseFloat(getComputedStyle(frame).borderTopWidth) < 1) {
      frame = frame.parentElement;
    }
    if (!frame) throw new Error("Composer frame has no border");
    while (frame.getAnimations().length > 0) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return getComputedStyle(frame).borderTopColor;
  });
}

// Soft translucent `border` in both themes: the frame keeps its rest border on focus and hover.
const FRAME_REST_BORDERS = {
  dark: "rgba(250, 250, 250, 0.035)",
  light: "rgba(26, 26, 30, 0.063)",
} as const;

for (const colorScheme of ["dark", "light"] as const) {
  test(`the composer frame keeps its rest border on focus in the ${colorScheme} theme`, async ({
    page,
  }) => {
    const agent = await seedMockAgentWorkspace({
      repoPrefix: "composer-frame-focus-",
      title: "Composer frame focus",
    });
    const rest = FRAME_REST_BORDERS[colorScheme];

    try {
      await page.emulateMedia({ colorScheme });
      await openAgentRoute(page, agent);
      const composer = composerLocator(page);
      await expectComposerVisible(page);
      await page.mouse.move(0, 0);
      await blurComposerInput(page);
      expect(await readSettledFrameBorder(page)).toBe(rest);

      await composer.click();
      await page.mouse.move(0, 0);
      await expectComposerFocused(page);
      expect(await readSettledFrameBorder(page)).toBe(rest);

      await composer.hover();
      expect(await readSettledFrameBorder(page)).toBe(rest);

      await page.mouse.move(0, 0);
      await blurComposerInput(page);
      expect(await readSettledFrameBorder(page)).toBe(rest);
    } finally {
      await agent.cleanup();
    }
  });
}
