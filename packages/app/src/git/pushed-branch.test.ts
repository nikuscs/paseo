import { describe, expect, it } from "vitest";
import { resolvePushedBranch } from "./pushed-branch";

const origin = "https://github.com/getpaseo/paseo.git";
const fork = "https://github.com/nikuscs/paseo.git";

describe("resolvePushedBranch", () => {
  it("uses the push remote's URL and the branch name on that remote", () => {
    expect(
      resolvePushedBranch({
        remoteUrl: origin,
        currentBranch: "local-name",
        upstreamRef: "refs/remotes/fork/remote-name",
        pushRemote: "fork",
        pushRemoteUrl: fork,
      }),
    ).toEqual({ remoteUrl: fork, branch: "remote-name" });
  });

  it("falls back to origin's URL for a branch pushed to origin by an older daemon", () => {
    expect(
      resolvePushedBranch({
        remoteUrl: origin,
        currentBranch: "feature",
        upstreamRef: "origin/feature",
      }),
    ).toEqual({ remoteUrl: origin, branch: "feature" });
  });

  it("offers nothing when an older daemon pushes to another remote", () => {
    expect(
      resolvePushedBranch({
        remoteUrl: origin,
        currentBranch: "feature",
        upstreamRef: "fork/feature",
        pushRemote: "fork",
      }),
    ).toBeNull();
  });
});
