export type ViewId = "history" | "changes" | "actions" | "releases" | "merge";

export type ThemeMode = "system" | "dark" | "light";

export type RepoModalMode = "open" | "clone" | "init" | null;

export interface AppInfo {
  appName: string;
  version: string;
  gitVersion: string;
  platform: string;
}

export interface BranchInfo {
  name: string;
  isHead: boolean;
  isRemote: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  targetOid: string | null;
}

export interface TagInfo {
  name: string;
  targetOid: string | null;
  message: string | null;
}

export interface StashInfo {
  index: number;
  message: string;
  oid: string;
}

export interface RemoteInfo {
  name: string;
  url: string | null;
}

export interface WorktreeInfo {
  name: string;
  path: string;
  isMain: boolean;
}

export interface RepoSummary {
  path: string;
  name: string;
  headBranch: string | null;
  headOid: string | null;
  isDetached: boolean;
  isBare: boolean;
  ahead: number;
  behind: number;
  changedCount: number;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  conflictedCount: number;
  inProgressState: string | null;
  localBranches: BranchInfo[];
  remoteBranches: BranchInfo[];
  tags: TagInfo[];
  stashes: StashInfo[];
  remotes: RemoteInfo[];
  worktrees: WorktreeInfo[];
}

export interface CommandLogEntry {
  id: string;
  repoPath: string | null;
  command: string;
  args: string[];
  stdoutLines: string[];
  stderrLines: string[];
  exitCode: number | null;
  durationMs: number;
  startedAt: string;
  status: "running" | "success" | "error";
}

export interface CommandOutputEvent {
  id: string;
  stream: "stdout" | "stderr";
  line: string;
}

export interface RepoFsChangedEvent {
  repoPath: string;
}

export interface RecentRepo {
  path: string;
  name: string;
  lastOpened: number;
}
