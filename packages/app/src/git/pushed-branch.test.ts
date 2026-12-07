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
    ).toEqual({ remoteUrl: fork, branch: "remote-name", forgeWeb: undefined });
  });

  it("falls back to origin's URL for a branch pushed to origin by an older daemon", () => {
    expect(
      resolvePushedBranch({
        remoteUrl: origin,
        currentBranch: "feature",
        upstreamRef: "origin/feature",
      }),
    ).toEqual({ remoteUrl: origin, branch: "feature", forgeWeb: undefined });
  });

  it("offers nothing when the daemon reports the branch has no push remote", () => {
    expect(
      resolvePushedBranch({
        remoteUrl: origin,
        currentBranch: "feature",
        upstreamRef: null,
        pushRemote: null,
        pushRemoteUrl: null,
      }),
    ).toBeNull();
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

  it("passes origin's forge web settings only to a branch pushed to origin", () => {
    const forgeWeb = { host: "git.example.com" };
    const base = { remoteUrl: origin, currentBranch: "feature", forgeWeb };
    expect(
      resolvePushedBranch({ ...base, pushRemote: "origin", pushRemoteUrl: origin })?.forgeWeb,
    ).toEqual(forgeWeb);
    expect(
      resolvePushedBranch({ ...base, pushRemote: "fork", pushRemoteUrl: fork })?.forgeWeb,
    ).toBeUndefined();
  });
});
