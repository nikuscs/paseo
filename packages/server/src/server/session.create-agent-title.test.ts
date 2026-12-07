import { describe, expect, test } from "vitest";

import { resolveCreateAgentTitles } from "./agent/create-agent-title.js";

describe("resolveCreateAgentTitles", () => {
  test("derives a provisional title from prompt when explicit title is absent", () => {
    const resolved = resolveCreateAgentTitles({
      configTitle: undefined,
      initialPrompt: "Implement auth retries with backoff\n\ninclude tests",
    });

    expect(resolved.explicitTitle).toBeNull();
    expect(resolved.provisionalTitle).toBe("Implement auth retries with backoff");
  });

  test("preserves explicit title and does not treat it as provisional", () => {
    const resolved = resolveCreateAgentTitles({
      configTitle: "  Keep This Title  ",
      initialPrompt: "Ignored prompt title",
    });

    expect(resolved.explicitTitle).toBe("Keep This Title");
    expect(resolved.provisionalTitle).toBe("Keep This Title");
  });

  test("reads composer tags by their names", () => {
    const resolved = resolveCreateAgentTitles({
      initialPrompt:
        "ask [[agent:b4b039d2|Ally]] to check [[workspace:/w/visual-polish|feat/visual-polish]] and [[image:att-1|cleanshot.jpg]]",
    });

    expect(resolved.provisionalTitle).toBe(
      "ask Ally to check feat/visual-polish and cleanshot.jpg",
    );
  });

  test("reads a tag whose ref escapes brackets, bars and line breaks", () => {
    const resolved = resolveCreateAgentTitles({
      initialPrompt: "open [[project:/x/app[2%5D%7Cb%0Ac|app(2)]] please",
    });

    expect(resolved.provisionalTitle).toBe("open app(2) please");
  });

  test("returns null values when prompt and title are empty", () => {
    const resolved = resolveCreateAgentTitles({
      configTitle: "   ",
      initialPrompt: "   ",
    });

    expect(resolved.explicitTitle).toBeNull();
    expect(resolved.provisionalTitle).toBeNull();
  });
});
