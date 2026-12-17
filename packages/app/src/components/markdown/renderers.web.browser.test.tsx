import { PortalProvider } from "@gorhom/portal";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActionRegistryProvider, createActionRegistry, createActionScopeStore } from "@/actions";
import { FloatingPanelPortalHost } from "@/components/ui/floating-panel-portal";
import { act, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { preloadMarkdownParser } from "react-native-enriched-markdown";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { AssistantFileLinkResolverProvider } from "@/assistant-file-links";
import { createElementClipboardContent } from "@/assistant-selection-copy/content.web";
import { MARKDOWN_COPY_TAG_ATTRIBUTE } from "@/assistant-selection-copy/markup";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { ForgeShorthandProvider } from "@/git/forge-shorthand";
import { i18n } from "@/i18n/i18next";
import { MarkdownRenderer } from "./renderer";
import { WEB_RENDERERS } from "./renderers.web";
import { PENDING_MARKDOWN_LINK } from "./streaming";
import { MarkdownStreamingContext } from "./streaming-context";

const Link = WEB_RENDERERS.link;
const LINK_TEXT = "src/index.ts";

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  await i18n.changeLanguage("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function anchorPropsFor(url: string) {
  return { href: url };
}

function renderAnchor(link: { url: string; sourceType?: "markdown" | "text" | "inline-code" }) {
  if (!Link) {
    throw new Error("Expected a web link renderer");
  }
  const anchorProps = anchorPropsFor(link.url);
  const client = new QueryClient();
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Link link={link} anchorProps={anchorProps}>
          {LINK_TEXT}
        </Link>
      </QueryClientProvider>,
    ),
  );
  const anchor = container.querySelector("a");
  if (!anchor) {
    throw new Error("Expected a rendered link");
  }
  return anchor;
}

it("marks a link it recognized from a path for selection copy", () => {
  const anchor = renderAnchor({ url: LINK_TEXT, sourceType: "text" });
  expect(anchor.getAttribute("href")).toBe(LINK_TEXT);
  expect(anchor.getAttribute("data-paseo-markdown-recognized-link")).toBe("true");
});

it("leaves an authored link wrapped", () => {
  const anchor = renderAnchor({ url: "https://example.test/doc", sourceType: "markdown" });
  expect(anchor.hasAttribute("data-paseo-markdown-recognized-link")).toBe(false);
});

const PENDING_LINK = { url: PENDING_MARKDOWN_LINK, sourceType: "markdown" as const };
const PENDING_ANCHOR_PROPS = {
  href: PENDING_MARKDOWN_LINK,
  style: { color: "rgb(56, 189, 248)" },
};

it("renders a pending streaming link as a non-interactive link-styled span", () => {
  if (!Link) {
    throw new Error("Expected a web link renderer");
  }
  const client = new QueryClient();
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <MarkdownStreamingContext.Provider value={true}>
          <Link link={PENDING_LINK} anchorProps={PENDING_ANCHOR_PROPS}>
            Paseo docs
          </Link>
        </MarkdownStreamingContext.Provider>
      </QueryClientProvider>,
    ),
  );
  expect(container.querySelector("a")).toBeNull();
  const span = container.querySelector("span");
  expect(span?.textContent).toBe("Paseo docs");
  expect(span?.style.color).toBe("rgb(56, 189, 248)");
  expect(span?.style.overflowWrap).toBe("anywhere");
});

it("rewrites navigable paseo:// links to in-app web routes on browser web and keeps custom app schemes", () => {
  const internalAnchor = renderAnchor({
    url: "paseo://h/srv-1/agent/agent-2",
    sourceType: "markdown",
  });
  expect(internalAnchor.getAttribute("href")).toBe("/h/srv-1/agent/agent-2");

  const customAnchor = renderAnchor({
    url: "vscode://file/tmp/a.ts",
    sourceType: "markdown",
  });
  expect(customAnchor.getAttribute("href")).toBe("vscode://file/tmp/a.ts");
});

const BLOCKED_LINKS = [
  { url: "javascript:alert(1)", sourceType: "markdown" as const },
  { url: "ms-msdt:/id%20PCWDiagnostic", sourceType: "markdown" as const },
  { url: "paseo://pair#offer=secret", sourceType: "markdown" as const },
  { url: "paseo://app/chat", sourceType: "markdown" as const },
];

it("renders blocked and unroutable paseo:// links as inert spans without an anchor", () => {
  if (!Link) {
    throw new Error("Expected a web link renderer");
  }
  for (const blockedLink of BLOCKED_LINKS) {
    const client = new QueryClient();
    const blockedAnchorProps = anchorPropsFor(blockedLink.url);
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Link link={blockedLink} anchorProps={blockedAnchorProps}>
            Blocked label
          </Link>
        </QueryClientProvider>,
      ),
    );
    expect(container.querySelector("a"), `expected no anchor for ${blockedLink.url}`).toBeNull();
    expect(container.textContent).toContain("Blocked label");
  }
});

const TEST_TOAST = { show: () => () => {}, copied: () => {}, error: () => {} };

describe("web markdown layout and scrolling", () => {
  function renderMarkdown(markdown: string, widthPx: number) {
    container.style.width = `${widthPx}px`;
    container.style.maxWidth = `${widthPx}px`;
    const client = new QueryClient();
    flushSync(() =>
      root.render(
        <QueryClientProvider client={client}>
          <I18nextProvider i18n={i18n}>
            <ToastApiProvider api={TEST_TOAST}>
              <MarkdownRenderer text={markdown} />
            </ToastApiProvider>
          </I18nextProvider>
        </QueryClientProvider>,
      ),
    );
  }

  beforeEach(async () => {
    await preloadMarkdownParser();
  });

  it("scrolls wide tables horizontally without crushing file-link columns and toggles scroll fades", async () => {
    const markdown = [
      "| # | Sev | Axis | Where | Problem | Likely fix |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 1 | P2 | [architecture.md](architecture.md) | [packages/kit-crauler/src/crauler-memory.driver.ts:65](packages/kit-crauler/src/crauler-memory.driver.ts:65) | Requires two-line docblocks on every exported arrow function and derived value in make; cleanup deleted them. | Restore the two-line docblocks or update the architecture reference if fewer docblocks are wanted. |",
    ].join("\n");

    renderMarkdown(markdown, 640);

    const scroll = container.querySelector<HTMLDivElement>("[data-markdown-table-scroll]");
    const table = scroll?.querySelector("table");
    const leftFade = container.querySelector<HTMLDivElement>('[data-markdown-table-fade="left"]');
    const rightFade = container.querySelector<HTMLDivElement>('[data-markdown-table-fade="right"]');
    if (!scroll || !table || !leftFade || !rightFade) {
      throw new Error("Expected rendered table scroll wrapper and fades");
    }

    // Wait for ResizeObserver / initial measurement to update edge fades.
    await vi.waitFor(() => {
      expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
      expect(rightFade.style.opacity).toBe("1");
    });
    expect(leftFade.style.opacity).toBe("0");
    expect(scroll.getBoundingClientRect().width).toBeLessThanOrEqual(640.5);

    const cells = Array.from(table.querySelectorAll("tbody td"));
    const indexWidth = cells[0]!.getBoundingClientRect().width;
    const axisLink = cells[2]!.querySelector("a")!;
    const problemWidth = cells[4]!.getBoundingClientRect().width;

    // Narrow numeric column stays compact, filename link stays on one line, prose column stays capped.
    expect(indexWidth).toBeLessThan(70);
    expect(axisLink.getBoundingClientRect().height).toBeLessThan(35);
    expect(problemWidth).toBeLessThanOrEqual(325);

    // Scroll to the middle: both fades show.
    scroll.scrollLeft = 80;
    scroll.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => {
      expect(leftFade.style.opacity).toBe("1");
      expect(rightFade.style.opacity).toBe("1");
    });

    // Scroll to the far right: only left fade shows.
    scroll.scrollLeft = scroll.scrollWidth;
    scroll.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => {
      expect(leftFade.style.opacity).toBe("1");
      expect(rightFade.style.opacity).toBe("0");
    });
  });

  it("keeps narrow tables full-width with no scroll or fades", async () => {
    renderMarkdown("| Key | Value |\n| --- | --- |\n| Host | Local |", 640);

    const scroll = container.querySelector<HTMLDivElement>("[data-markdown-table-scroll]")!;
    const table = scroll.querySelector("table")!;
    const leftFade = container.querySelector<HTMLDivElement>('[data-markdown-table-fade="left"]')!;
    const rightFade = container.querySelector<HTMLDivElement>(
      '[data-markdown-table-fade="right"]',
    )!;

    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
    expect(table.getBoundingClientRect().width).toBeGreaterThanOrEqual(638);
    expect(leftFade.style.opacity).toBe("0");
    expect(rightFade.style.opacity).toBe("0");
  });

  it("lets a two-column table with a long description fill the container without awkward capping", () => {
    const markdown = [
      "| Flag | Description |",
      "| --- | --- |",
      "| `--verbose` | Prints detailed diagnostic output for every step of the sync pipeline including timings and network retries. |",
    ].join("\n");

    renderMarkdown(markdown, 640);

    const scroll = container.querySelector<HTMLDivElement>("[data-markdown-table-scroll]")!;
    const cells = Array.from(scroll.querySelectorAll("tbody td"));
    const flagWidth = cells[0]!.getBoundingClientRect().width;
    const descWidth = cells[1]!.getBoundingClientRect().width;

    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
    expect(descWidth).toBeGreaterThan(flagWidth * 2);
  });

  it("constrains wide tables nested inside blockquotes and lists", async () => {
    const tableRows = [
      "| Col One | Col Two | Col Three | Col Four | Col Five | Col Six |",
      "| --- | --- | --- | --- | --- | --- |",
      "| alpha-value | beta-value | gamma-value | delta-value | epsilon-value | zeta-value |",
    ];
    const markdown = [
      ...tableRows.map((line) => `> ${line}`),
      "",
      `- Item with table:`,
      "",
      ...tableRows.map((line) => `  ${line}`),
    ].join("\n");

    renderMarkdown(markdown, 420);

    const blockquote = container.querySelector("blockquote")!;
    const list = container.querySelector("ul")!;
    const scrollers = Array.from(
      container.querySelectorAll<HTMLDivElement>("[data-markdown-table-scroll]"),
    );

    expect(scrollers).toHaveLength(2);
    expect(blockquote.getBoundingClientRect().width).toBeLessThanOrEqual(420.5);
    expect(list.getBoundingClientRect().width).toBeLessThanOrEqual(420.5);
    for (const scroller of scrollers) {
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    }
  });

  it("wraps long unbroken inline code spans inside narrow containers", () => {
    const longToken = "super_long_unbroken_identifier_".repeat(4);
    renderMarkdown(`Check \`${longToken}\` in prose.`, 320);

    const code = container.querySelector("code")!;
    expect(getComputedStyle(code).overflowWrap).toBe("break-word");
    expect(code.getBoundingClientRect().width).toBeLessThanOrEqual(320.5);
  });

  it("scrolls long web code blocks horizontally instead of wrapping lines", () => {
    const longLine = `const payload = "${"abcdefghij".repeat(20)}";`;
    renderMarkdown(`\`\`\`ts\n${longLine}\n\`\`\``, 360);

    const pre = container.querySelector<HTMLElement>(`[${MARKDOWN_COPY_TAG_ATTRIBUTE}="pre"]`)!;
    const code = pre.querySelector<HTMLElement>(
      `:scope > [${MARKDOWN_COPY_TAG_ATTRIBUTE}="code"]`,
    )!;
    const contentSpan = code.firstElementChild as HTMLElement;

    expect(pre.getBoundingClientRect().width).toBeLessThanOrEqual(360.5);
    expect(code.scrollWidth).toBeGreaterThan(code.clientWidth);
    // Single unwrapped line + vertical padding stays well under 60px.
    expect(code.getBoundingClientRect().height).toBeLessThan(60);
    expect(getComputedStyle(code).whiteSpace).toBe("pre");
    // Trailing right padding stays preserved at max horizontal scroll.
    expect(getComputedStyle(contentSpan).paddingRight).toBe("12px");
    expect(code.scrollWidth).toBeGreaterThanOrEqual(
      Math.floor(contentSpan.getBoundingClientRect().width),
    );
  });

  it("toggles RTL table scroll fades in the right direction", async () => {
    container.dir = "rtl";
    try {
      const markdown = [
        "| Col One | Col Two | Col Three | Col Four | Col Five | Col Six |",
        "| --- | --- | --- | --- | --- | --- |",
        "| alpha-value | beta-value | gamma-value | delta-value | epsilon-value | zeta-value |",
      ].join("\n");

      renderMarkdown(markdown, 360);

      const scroll = container.querySelector<HTMLDivElement>("[data-markdown-table-scroll]")!;
      const leftFade = container.querySelector<HTMLDivElement>(
        '[data-markdown-table-fade="left"]',
      )!;
      const rightFade = container.querySelector<HTMLDivElement>(
        '[data-markdown-table-fade="right"]',
      )!;

      // RTL starts at the right edge, so only the left fade should show initially.
      await vi.waitFor(() => {
        expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
        expect(leftFade.style.opacity).toBe("1");
        expect(rightFade.style.opacity).toBe("0");
      });

      scroll.scrollLeft = -60;
      scroll.dispatchEvent(new Event("scroll"));
      await vi.waitFor(() => {
        expect(leftFade.style.opacity).toBe("1");
        expect(rightFade.style.opacity).toBe("1");
      });

      scroll.scrollLeft = -(scroll.scrollWidth - scroll.clientWidth);
      scroll.dispatchEvent(new Event("scroll"));
      await vi.waitFor(() => {
        expect(leftFade.style.opacity).toBe("0");
        expect(rightFade.style.opacity).toBe("1");
      });
    } finally {
      container.dir = "";
    }
  });

  it("serializes a web table cleanly for its Copy table button without fade or button chrome", () => {
    renderMarkdown("| Name | Status |\n| --- | --- |\n| API | Ready |", 640);

    const scroll = container.querySelector<HTMLDivElement>("[data-markdown-table-scroll]")!;
    const copyButton = container.querySelector<HTMLElement>('[aria-label="Copy table"]');
    expect(copyButton).not.toBeNull();
    expect(getComputedStyle(copyButton!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");

    const content = createElementClipboardContent(scroll);
    expect(content?.plainText).toBe("| Name | Status |\n| :-- | :-- |\n| API | Ready |");
    expect(content?.html).toContain("<table>");
    expect(content?.html).not.toContain("Copy table");
  });
});

describe("web markdown reference chips", () => {
  function renderReply(markdown: string) {
    const client = new QueryClient();
    const scopes = createActionScopeStore();
    const actions = createActionRegistry({ scopes });
    flushSync(() =>
      root.render(
        <QueryClientProvider client={client}>
          <I18nextProvider i18n={i18n}>
            <ToastApiProvider api={TEST_TOAST}>
              <ActionRegistryProvider actions={actions} scopes={scopes}>
                <PortalProvider>
                  <MarkdownRenderer text={markdown} />
                  <FloatingPanelPortalHost />
                </PortalProvider>
              </ActionRegistryProvider>
            </ToastApiProvider>
          </I18nextProvider>
        </QueryClientProvider>,
      ),
    );
  }

  beforeEach(async () => {
    await preloadMarkdownParser();
  });

  it("draws a recognized path as a file chip with its name and copies the full path", async () => {
    renderReply("Edited /repo/src/AGENTS.md:12 for you.");
    await expect
      .poll(() => container.querySelector('[data-reference-chip="file"]')?.textContent)
      .toBe("AGENTS.md:12");
    const message = container.querySelector("a")?.closest("p") ?? container;
    expect(createElementClipboardContent(message)?.plainText).toContain("/repo/src/AGENTS.md:12");
  });

  it("keeps a markdown link's words on its chip", async () => {
    renderReply("Read [the setup guide](/repo/docs/setup.md).");
    await expect
      .poll(() => container.querySelector('[data-reference-chip="file"]')?.textContent)
      .toBe("the setup guide");
  });

  it("leaves web links as plain links", async () => {
    renderReply("See [Paseo](https://paseo.sh).");
    await expect.poll(() => container.querySelector("a")?.textContent).toBe("Paseo");
    expect(container.querySelector("[data-reference-chip]")).toBeNull();
  });

  it("opens right-click copy actions for paths, URLs, agents and workspaces", async () => {
    const rightClick = (selector: string) => {
      const target = container.querySelector(selector);
      expect(target).not.toBeNull();
      flushSync(() => {
        target!.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: 40,
            clientY: 40,
          }),
        );
      });
    };

    renderReply(
      "Path /repo/src/AGENTS.md, link https://paseo.sh, agent [[agent:agt_123|Fix login]], workspace [[workspace:/worktrees/paseo/feat|feat]].",
    );
    await expect
      .poll(() => container.querySelector('[data-reference-chip="workspace"]')?.textContent)
      .toBe("feat");

    rightClick('[data-reference-chip="file"]');
    await expect
      .poll(
        () => document.querySelector('[data-testid="markdown-link-menu-copy-path"]')?.textContent,
      )
      .toContain("Copy path");

    rightClick('a[href="https://paseo.sh"]');
    await expect
      .poll(() => document.querySelector('[data-testid="markdown-link-menu-copy"]')?.textContent)
      .toContain("Copy link");

    rightClick('[data-reference-chip="agent"]');
    await expect
      .poll(
        () =>
          document.querySelector('[data-testid="markdown-link-menu-copy-agent-id"]')?.textContent,
      )
      .toContain("Copy agent id");

    rightClick('[data-reference-chip="workspace"]');
    await expect
      .poll(
        () => document.querySelector('[data-testid="markdown-link-menu-copy-path"]')?.textContent,
      )
      .toContain("Copy workspace path");
  });
});

const NOOP_TOAST = { show: () => () => {}, copied: () => {}, error: () => {} };
const TEST_FORGE_WEB = { host: "github.com", referenceRepository: "paseo-app/paseo" };

function renderMarkdownWithProviders(
  text: string,
  options: { workspaceRoot?: string; forgeShorthand?: boolean; streaming?: boolean } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let content: ReactNode = <MarkdownRenderer text={text} streaming={options.streaming} />;
  if (options.workspaceRoot) {
    content = (
      <AssistantFileLinkResolverProvider workspaceRoot={options.workspaceRoot}>
        {content}
      </AssistantFileLinkResolverProvider>
    );
  }
  if (options.forgeShorthand) {
    content = (
      <ForgeShorthandProvider
        forge="github"
        remoteUrl="https://github.com/paseo-app/paseo.git"
        forgeWeb={TEST_FORGE_WEB}
      >
        {content}
      </ForgeShorthandProvider>
    );
  }
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <ToastApiProvider api={NOOP_TOAST}>
            <button type="button">Before</button>
            {content}
            <button type="button">After</button>
          </ToastApiProvider>
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  );
}

describe("web Markdown link tooltips", () => {
  beforeEach(async () => {
    await preloadMarkdownParser();
  });

  it("shows destination URL tooltip on hover and keyboard focus for external aliased links", async () => {
    renderMarkdownWithProviders("Read [Paseo Docs](https://paseo.sh/docs).");

    const link = page.getByRole("link", { name: "Paseo Docs", exact: true });
    const tooltip = page.getByRole("tooltip");

    await link.hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("https://paseo.sh/docs");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    await page.getByRole("button", { name: "Before" }).click();
    await userEvent.keyboard("{Tab}");
    await expect.element(link).toHaveFocus();
    await expect.element(tooltip).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("https://paseo.sh/docs");

    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByRole("button", { name: "After" })).toHaveFocus();
    await expect.element(tooltip).not.toBeInTheDocument();
  });

  it("shows destination tooltips for paseo:// and custom-scheme links", async () => {
    renderMarkdownWithProviders(
      "Open [worker](paseo://h/srv-1/agent/agent-2) or [editor](vscode://file/tmp/a.ts).",
    );

    const tooltip = page.getByRole("tooltip");

    await page.getByRole("link", { name: "worker", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("paseo://h/srv-1/agent/agent-2");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    await page.getByRole("link", { name: "editor", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("vscode://file/tmp/a.ts");
  });

  it("keeps blocked schemes as inert spans without tooltips", async () => {
    renderMarkdownWithProviders("Ignore [bad](javascript:alert(1)).");

    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("bad");

    await page.getByText("bad", { exact: true }).hover();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect.element(page.getByRole("tooltip")).not.toBeInTheDocument();
  });

  it("skips redundant tooltip for bare autolinks whose visible text matches the URL", async () => {
    renderMarkdownWithProviders("Visit https://example.com or https://example.com/docs today.");

    const originLink = page.getByRole("link", { name: "https://example.com", exact: true });
    await originLink.hover();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect.element(page.getByRole("tooltip")).not.toBeInTheDocument();

    const pathLink = page.getByRole("link", { name: "https://example.com/docs", exact: true });
    await pathLink.hover();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect.element(page.getByRole("tooltip")).not.toBeInTheDocument();

    await page.getByRole("button", { name: "Before" }).click();
    await userEvent.keyboard("{Tab}");
    await expect.element(originLink).toHaveFocus();
    await expect.element(page.getByRole("tooltip")).not.toBeInTheDocument();
  });

  it("preserves workspace file link tooltipPath and forge shorthand tooltips", async () => {
    renderMarkdownWithProviders(
      'Check [file](/repo/src/index.ts:12), [titled file](/repo/guide.md "Read guide"), and #123.',
      {
        workspaceRoot: "/repo",
        forgeShorthand: true,
      },
    );

    const tooltip = page.getByRole("tooltip");

    const fileLink = page.getByRole("link", { name: "file", exact: true });
    expect(fileLink.element().hasAttribute("title")).toBe(false);
    await fileLink.hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    expect(tooltip.element().textContent).toBe("src/index.ts:12");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    const titledFileLink = page.getByRole("link", { name: "titled file", exact: true });
    expect(titledFileLink.element().hasAttribute("title")).toBe(false);
    await titledFileLink.hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("Read guide");
    await expect.element(tooltip).toHaveTextContent("guide.md");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    await page.getByRole("link", { name: "#123", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect
      .element(tooltip)
      .toHaveTextContent("https://github.com/paseo-app/paseo/issues/123");
  });

  it("shows destination tooltips for www autolinks and mailto links", async () => {
    renderMarkdownWithProviders("Visit www.example.com or email user@example.com.");

    const tooltip = page.getByRole("tooltip");

    await page.getByRole("link", { name: "www.example.com", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("http://www.example.com/");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    await page.getByRole("link", { name: "user@example.com", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("mailto:user@example.com");
  });

  it("renders Markdown link titles in TooltipContent and strips native anchor title", async () => {
    renderMarkdownWithProviders(
      'See [Docs](https://paseo.sh/docs "Official documentation"), [Same](https://paseo.sh/same "https://paseo.sh/same"), and [https://example.com](https://example.com "Titled bare URL").',
    );

    const tooltip = page.getByRole("tooltip");
    const docsLink = page.getByRole("link", { name: "Docs", exact: true });
    expect(docsLink.element().hasAttribute("title")).toBe(false);

    await docsLink.hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("Official documentation");
    await expect.element(tooltip).toHaveTextContent("https://paseo.sh/docs");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    const sameLink = page.getByRole("link", { name: "Same", exact: true });
    expect(sameLink.element().hasAttribute("title")).toBe(false);

    await sameLink.hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    expect(tooltip.element().textContent).toBe("https://paseo.sh/same");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    const bareTitledLink = page.getByRole("link", { name: "https://example.com", exact: true });
    expect(bareTitledLink.element().hasAttribute("title")).toBe(false);
    await bareTitledLink.hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("Titled bare URL");
  });

  it("does not misclassify unresolved file:line or Windows drive links as external protocols", async () => {
    renderMarkdownWithProviders(
      "Check [readme](README.md:10), [docker](Dockerfile:3), [app](C:\\Users\\Me\\App.ts), and [phone](tel:5550100).",
    );

    const tooltip = page.getByRole("tooltip");

    for (const label of ["readme", "docker"]) {
      await page.getByRole("link", { name: label, exact: true }).hover();
      await new Promise((resolve) => setTimeout(resolve, 500));
      await expect.element(tooltip).not.toBeInTheDocument();
    }

    await page.getByRole("link", { name: "app", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    expect(tooltip.element().textContent).toBe("C:/Users/Me/App.ts");

    await page.getByRole("button", { name: "Before" }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();

    await page.getByRole("link", { name: "phone", exact: true }).hover();
    await expect.element(tooltip, { timeout: 2000 }).toBeVisible();
    await expect.element(tooltip).toHaveTextContent("tel:5550100");
  });
});

describe("web Markdown block spacing", () => {
  const QUOTE = [
    "> First paragraph of the quote.",
    ">",
    "> Second paragraph of the quote.",
    ">",
    "> Third paragraph of the quote.",
  ].join("\n");

  beforeEach(async () => {
    await preloadMarkdownParser();
  });

  function paragraphGaps(quote: Element) {
    const rects = Array.from(quote.querySelectorAll(":scope > p")).map((p) =>
      p.getBoundingClientRect(),
    );
    return rects.slice(1).map((rect, index) => rect.top - rects[index].bottom);
  }

  function renderedQuoteGaps(text: string, options: { streaming?: boolean } = {}) {
    renderMarkdownWithProviders(text, options);
    const quote = container.querySelector("blockquote");
    if (!quote) {
      throw new Error("Expected a rendered quote");
    }
    return paragraphGaps(quote);
  }

  // The reference is the quote as it renders once the reply is complete and the quote has a block
  // after it, so the expected gap is whatever the document puts between blocks.
  function completedQuoteGaps() {
    const gaps = renderedQuoteGaps(`${QUOTE}\n\nA paragraph after the quote.`);
    expect(gaps).toHaveLength(2);
    expect(gaps.every((gap) => gap > 0)).toBe(true);
    act(() => root.unmount());
    root = createRoot(container);
    return gaps;
  }

  it("keeps every paragraph gap in a quote while text streams below it", () => {
    const expected = completedQuoteGaps();
    const gaps = renderedQuoteGaps(
      `${QUOTE}\n\nThe next paragraph has one complete line.\nAnd a second line still arriving`,
      { streaming: true },
    );
    // The quote and the text below it are separate Markdown documents while streaming.
    expect(container.querySelectorAll(".enrm-text").length).toBeGreaterThan(1);
    expect(gaps).toEqual(expected);
  });

  it("keeps every paragraph gap in a quote that ends the message", () => {
    const expected = completedQuoteGaps();
    expect(renderedQuoteGaps(QUOTE)).toEqual(expected);
    act(() => root.unmount());
    root = createRoot(container);
    expect(renderedQuoteGaps(QUOTE, { streaming: true })).toEqual(expected);
  });

  it.each([
    ["paragraph", "A paragraph\n\nAnother paragraph"],
    ["quote", QUOTE],
    ["list", "- one\n- two\n  - nested"],
    ["quote in a list item", "- one\n  > quoted\n  >\n  > again"],
    ["list in a quote", "> intro\n>\n> - one\n> - two"],
    ["quote in a quote", "> outer\n>\n> > inner\n> >\n> > again"],
    ["code block", "```\nconst a = 1;\n```"],
  ])("adds no space after a final %s", (_name, markdown) => {
    renderMarkdownWithProviders(markdown);
    const text = container.querySelector(".enrm-text");
    if (!text) {
      throw new Error("Expected rendered Markdown");
    }
    // A list or quote is its own formatting context, so a margin on its last descendant adds space
    // below the document instead of collapsing out of it. Every element that ends the document is
    // checked, down to the last leaf.
    const trailingMargins: string[] = [];
    for (let element = text.lastElementChild; element; element = element.lastElementChild) {
      trailingMargins.push(`${element.tagName} ${getComputedStyle(element).marginBottom}`);
    }
    expect(trailingMargins.filter((margin) => !margin.endsWith(" 0px"))).toEqual([]);
  });
});

describe("web Markdown strikethrough", () => {
  beforeEach(async () => {
    await preloadMarkdownParser();
  });

  it("renders single-tilde approximations and paths literally without strikethrough", () => {
    renderMarkdownWithProviders(
      [
        "Add sponsors (~€1,100/mo) and `example.app` (~€400/mo), and core recurring revenue...",
        "",
        "Latencies ~10ms to ~20ms, (~$500) and (~$400), (~/dev/paseo) and (~/Downloads), `~foo~`.",
      ].join("\n"),
    );

    expect(container.querySelectorAll("del, s")).toHaveLength(0);
    expect(container.textContent).toContain("(~€1,100/mo)");
    expect(container.textContent).toContain("(~€400/mo)");
    expect(container.textContent).toContain("(~$500) and (~$400)");
    expect(container.textContent).toContain("(~/dev/paseo) and (~/Downloads)");
    expect(container.querySelector("code")?.textContent).toBe("example.app");
  });

  it("renders double-tilde strikethrough while keeping inline code intact", () => {
    renderMarkdownWithProviders("Keep `~foo~` and strike ~~deleted~~.");

    const struck = container.querySelectorAll("del, s");
    expect(struck).toHaveLength(1);
    expect(struck[0]?.textContent).toBe("deleted");
    expect(container.querySelector("code")?.textContent).toBe("~foo~");
  });
});
