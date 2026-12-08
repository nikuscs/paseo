import { describe, expect, it, vi } from "vitest";
import type { PluginWorkspaceHeaderIconContribution } from "@getpaseo/plugin/client";
import type { InstalledPlugin } from "../types";
import { parseWorkspaceHeaderIcon, resolveWorkspaceHeaderIcon } from "./index";

function pluginWith(
  serverId: string,
  workspaceHeaderIcons: PluginWorkspaceHeaderIconContribution[],
): InstalledPlugin {
  return {
    id: `plugin-${serverId}`,
    serverId,
    workspaceHeaderIcons,
  } as unknown as InstalledPlugin;
}

describe("parseWorkspaceHeaderIcon", () => {
  it("accepts safe data image URIs, inline SVG with tint, emoji, and Lucide names", () => {
    expect(
      parseWorkspaceHeaderIcon({
        imageUri: "data:image/png;base64,iVBORw0KGgo=",
        borderRadiusRatio: 0.3,
      }),
    ).toEqual({
      kind: "image",
      imageUri: "data:image/png;base64,iVBORw0KGgo=",
      borderRadiusRatio: 0.3,
    });

    expect(
      parseWorkspaceHeaderIcon({
        svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="currentColor"/></svg>',
        color: "#89D3AE",
      }),
    ).toEqual({
      kind: "svg",
      svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="currentColor"/></svg>',
      color: "#89D3AE",
    });

    expect(parseWorkspaceHeaderIcon({ emoji: "🤖" })).toEqual({ kind: "emoji", emoji: "🤖" });
    expect(parseWorkspaceHeaderIcon("Bot")).toEqual({ kind: "lucide", name: "Bot" });
  });

  it("rejects remote URLs, unsafe SVGs, and unknown Lucide names", () => {
    expect(parseWorkspaceHeaderIcon({ imageUri: "https://example.com/a.png" })).toBeNull();
    expect(parseWorkspaceHeaderIcon({ imageUri: "javascript:alert(1)" })).toBeNull();
    expect(parseWorkspaceHeaderIcon({ svg: "<svg><script>alert(1)</script></svg>" })).toBeNull();
    expect(parseWorkspaceHeaderIcon("NotARealIconName")).toBeNull();
    expect(parseWorkspaceHeaderIcon(null)).toBeNull();
  });
});

describe("resolveWorkspaceHeaderIcon", () => {
  it("resolves only from the matching host and skips throwing contributors", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plugins = [
      pluginWith("other-host", [{ id: "other", resolve: () => ({ emoji: "🦊" }) }]),
      pluginWith("host-1", [
        {
          id: "broken",
          resolve: () => {
            throw new Error("boom");
          },
        },
        { id: "pass", resolve: () => null },
        { id: "winner", resolve: (ctx) => (ctx.agentId === "a1" ? { emoji: "🤖" } : null) },
      ]),
    ];

    expect(
      resolveWorkspaceHeaderIcon(plugins, "host-1", {
        hostId: "host-1",
        workspaceId: "ws-1",
        agentId: "a1",
        backdrop: "#111111",
      }),
    ).toEqual({ kind: "emoji", emoji: "🤖" });

    expect(
      resolveWorkspaceHeaderIcon(plugins, "host-1", {
        hostId: "host-1",
        workspaceId: "ws-1",
        agentId: "a2",
        backdrop: "#111111",
      }),
    ).toBeNull();

    warn.mockRestore();
  });
});
