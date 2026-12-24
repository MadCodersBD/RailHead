import type { BranchInfo, RemoteInfo, RepoSummary } from "@/types/ipc";

/** Splits "origin/feat/x" using the configured remotes, whose names may contain "/". */
export function splitUpstream(
  upstream: string | null,
  remotes: RemoteInfo[],
): { remote: string; branch: string } | null {
  if (!upstream) return null;
  const remote = remotes
    .map((r) => r.name)
    .filter((name) => upstream.startsWith(`${name}/`))
    .sort((a, b) => b.length - a.length)[0];
  return remote ? { remote, branch: upstream.slice(remote.length + 1) } : null;
}

/** The checked-out branch, if it exists and has not been published. */
export function unpublishedHead(summary: RepoSummary | undefined): BranchInfo | undefined {
  if (!summary || summary.isDetached) return undefined;
  return summary.localBranches.find((b) => b.isHead && !b.upstream);
}
