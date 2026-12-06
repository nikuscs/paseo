import { createEntityRefs } from "@getpaseo/plugin/client/host";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { queryClient as appQueryClient } from "@/data/query-client";
import { projectIconCache } from "@/projects/icon-cache";
import { projectIconCacheStorage } from "@/projects/icon-cache-storage";
import { useSessionStore, type ProjectDescriptor } from "@/stores/session-store";
import { seedSessionHosts } from "@/test/seed-session";
import { ProjectIcon } from "./project-icon";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const refs = createEntityRefs();

function project(revision: string): ProjectDescriptor {
  return {
    projectId: "project-a",
    projectKey: "project-key-a",
    projectDisplayName: "acme/paseo",
    projectCustomName: null,
    projectIconRevision: revision,
    projectRootPath: "/projects/paseo",
    projectKind: "git",
  };
}

async function seedHost(serverId: string, revisions: string[], current: string) {
  seedSessionHosts([serverId]);
  useSessionStore.getState().setProjects(serverId, [project(current)]);
  // What an earlier launch persisted: the icon per revision, read back before any host connects.
  await projectIconCacheStorage.setItem(
    "@paseo:project-icon-cache",
    JSON.stringify({
      version: 1,
      entries: revisions.map((revision) => ({
        serverId,
        projectId: "project-a",
        revision,
        icon: { data: TINY_PNG_BASE64, mimeType: `image/png;rev=${revision}` },
      })),
    }),
  );
  projectIconCache.setHosts([serverId]);
  await projectIconCache.restore();
}

// Plugin surfaces render under their own query client.
function renderInPlugin(ui: React.ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

function iconSource(testID: string): string | null {
  return screen.getByTestId(testID).querySelector("img")?.getAttribute("src") ?? null;
}

afterEach(() => {
  cleanup();
  appQueryClient.clear();
});

describe("plugin ProjectIcon", () => {
  it("draws the persisted icon before the host connects", async () => {
    await seedHost("host-cached", ["rev-1"], "rev-1");

    renderInPlugin(
      <ProjectIcon project={refs.project("host-cached", "project-a")} testID="icon" />,
    );

    expect(iconSource("icon")).toBe(`data:image/png;rev=rev-1;base64,${TINY_PNG_BASE64}`);
  });

  it("follows the project's icon revision", async () => {
    await seedHost("host-revised", ["rev-1", "rev-2"], "rev-1");
    renderInPlugin(
      <ProjectIcon project={refs.project("host-revised", "project-a")} testID="icon" />,
    );

    act(() => useSessionStore.getState().setProjects("host-revised", [project("rev-2")]));

    expect(iconSource("icon")).toBe(`data:image/png;rev=rev-2;base64,${TINY_PNG_BASE64}`);
  });

  it("draws the lettered square without a cached icon", async () => {
    await seedHost("host-empty", [], "rev-1");

    renderInPlugin(
      <ProjectIcon project={refs.project("host-empty", "project-a")} size={24} testID="icon" />,
    );

    expect(iconSource("icon")).toBeNull();
    expect(screen.getByTestId("icon").textContent).toBe("P");
  });

  it("letters an unknown project from its display name", () => {
    seedSessionHosts(["host-unknown"]);

    renderInPlugin(
      <ProjectIcon
        project={refs.project("host-unknown", "missing")}
        displayName="zebra"
        testID="icon"
      />,
    );

    expect(screen.getByTestId("icon").textContent).toBe("Z");
  });
});
