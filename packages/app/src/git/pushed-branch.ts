import type { ForgeBranchTreeUrlInput } from "@/git/forge-url";

export interface PushedBranchStatus {
  remoteUrl?: string | null;
  forgeWeb?: ForgeBranchTreeUrlInput["forgeWeb"];
  currentBranch?: string | null;
  upstreamRef?: string | null;
  pushRemote?: string | null;
  pushRemoteUrl?: string | null;
}

/**
 * Where the branch was pushed: the push remote's URL and the branch's name there. A fork setup
 * pushes to a remote other than origin, so origin's URL would open a missing branch. Daemons
 * that predate pushRemoteUrl only report origin's URL, so the link is offered only when the
 * branch pushes to origin.
 */
export interface PushedBranch {
  remoteUrl: string;
  branch: string;
  /** Origin's forge web settings, offered only for a branch pushed to origin. */
  forgeWeb: ForgeBranchTreeUrlInput["forgeWeb"];
}

export function resolvePushedBranch(status: PushedBranchStatus | null): PushedBranch | null {
  // Null means the branch has nowhere to push, so there is no page to open.
  if (!status || status.pushRemote === null) return null;
  // COMPAT(pushRemote): daemons that predate it omit the field and push only to origin.
  const pushRemote = status.pushRemote ?? "origin";
  const remoteUrl =
    status.pushRemoteUrl ?? (pushRemote === "origin" ? (status.remoteUrl ?? null) : null);
  // The daemon reports upstreamRef as "refs/remotes/<remote>/<branch>".
  const upstream = status.upstreamRef?.replace(/^refs\/remotes\//, "");
  const prefix = `${pushRemote}/`;
  const branch = upstream?.startsWith(prefix)
    ? upstream.slice(prefix.length)
    : status.currentBranch;
  if (!remoteUrl || !branch) return null;
  const forgeWeb = pushRemote === "origin" ? status.forgeWeb : undefined;
  return { remoteUrl, branch, forgeWeb };
}
