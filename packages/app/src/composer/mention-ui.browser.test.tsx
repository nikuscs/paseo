import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MentionProjectIcon } from "@/composer/mention-ui";
import { queryClient } from "@/data/query-client";
import { projectIconCache } from "@/projects/icon-cache";
import { projectIconCacheStorage } from "@/projects/icon-cache-storage";
import { useSessionStore } from "@/stores/session-store";
import { seedSessionHosts } from "@/test/seed-session";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

afterEach(() => {
  cleanup();
  queryClient.clear();
});

describe("MentionProjectIcon", () => {
  it("draws a project's custom icon, as the sidebar does", async () => {
    seedSessionHosts(["host-a"]);
    useSessionStore.getState().setProjects("host-a", [
      {
        projectId: "project-a",
        projectDisplayName: "acme/paseo",
        projectCustomName: null,
        projectCustomIconRevision: "custom-1",
        projectIconRevision: "custom-1",
        projectRootPath: "/projects/paseo",
        projectKind: "git",
      },
    ]);
    await projectIconCacheStorage.setItem(
      "@paseo:project-icon-cache",
      JSON.stringify({
        version: 1,
        entries: [
          {
            serverId: "host-a",
            projectId: "project-a",
            revision: "custom-1",
            icon: { data: TINY_PNG_BASE64, mimeType: "image/png" },
          },
        ],
      }),
    );
    projectIconCache.setHosts(["host-a"]);
    await projectIconCache.restore();

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MentionProjectIcon serverId="host-a" rootPath="/projects/paseo" name="paseo" size={14} />
      </QueryClientProvider>,
    );

    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      `data:image/png;base64,${TINY_PNG_BASE64}`,
    );
  });

  it("letters a workspace row with its project's initial", () => {
    seedSessionHosts(["host-b"]);
    useSessionStore.getState().setProjects("host-b", [
      {
        projectId: "project-b",
        projectDisplayName: "acme/zebra",
        projectCustomName: null,
        projectRootPath: "/projects/zebra",
        projectKind: "git",
      },
    ]);

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MentionProjectIcon serverId="host-b" rootPath="/projects/zebra" name="main" size={14} />
      </QueryClientProvider>,
    );

    expect(container.textContent).toBe("Z");
  });
});
