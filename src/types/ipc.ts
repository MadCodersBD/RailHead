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

// --- Phase 2: Commit Graph, Diffs, Staging & Daily Git ---

export interface CommitRefBadge {
  name: string;
  refType: "head" | "local" | "remote" | "tag";
  isCurrent: boolean;
}

export interface LaneSegment {
  col: number;
  colorIdx: number;
}

export interface GraphEdge {
  fromCol: number;
  toCol: number;
  colorIdx: number;
  isMerge: boolean;
}

export interface GraphCommitRow {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorTime: number;
  summary: string;
  message: string;
  refs: CommitRefBadge[];
  col: number;
  colorIdx: number;
  laneCount: number;
  incomingLanes: LaneSegment[];
  outgoingLanes: LaneSegment[];
  convergingEdges: GraphEdge[];
  outgoingEdges: GraphEdge[];
}

export interface GraphQuery {
  branch?: string | null;
  search?: string | null;
  pathFilter?: string | null;
  sortByDate?: boolean;
  limit?: number;
}

export interface CommitFileChange {
  path: string;
  oldPath: string | null;
  status: string;
  additions: number;
  deletions: number;
}

export interface CommitDetail {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorTime: number;
  committerName: string;
  committerEmail: string;
  committerTime: number;
  summary: string;
  message: string;
  files: CommitFileChange[];
}

export interface FileStatusItem {
  path: string;
  oldPath: string | null;
  statusCode: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
}

export interface WorkingTreeStatus {
  staged: FileStatusItem[];
  unstaged: FileStatusItem[];
  conflicted: FileStatusItem[];
}

export interface DiffLine {
  origin: "+" | "-" | " ";
  oldLineno: number | null;
  newLineno: number | null;
  content: string;
  lineIndex: number;
}

export interface DiffHunk {
  index: number;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  oldPath: string | null;
  isBinary: boolean;
  isUntracked: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface RebaseCommitItem {
  oid: string;
  shortOid: string;
  summary: string;
  message: string;
}

export type RebaseAction = "pick" | "reword" | "squash" | "fixup" | "drop";

export interface RebaseStep {
  oid: string;
  action: RebaseAction;
  message?: string | null;
}

export type ActiveModal =
  | { type: "branch-create"; startPoint?: string }
  | { type: "branch-rename"; oldName: string }
  | { type: "tag-create"; targetOid?: string }
  | { type: "stash-create" }
  | { type: "stash-preview"; index: number; message: string }
  | { type: "reset-confirm"; oid: string; shortOid: string; summary: string }
  | { type: "interactive-rebase"; baseOid: string; baseShortOid: string }
  | null;

// --- Phase 3: 3-Way Merge Conflict Resolver ---

export interface ConflictedFileSummary {
  path: string;
  conflictCount: number;
  hasBase: boolean;
  hasOurs: boolean;
  hasTheirs: boolean;
  isBinary: boolean;
}

export interface ConflictState {
  inProgress: string | null;
  oursLabel: string;
  theirsLabel: string;
  conflictedFiles: ConflictedFileSummary[];
  resolvedFiles: string[];
}

export interface ConflictBlock {
  index: number;
  startLine: number;
  endLine: number;
  oursText: string;
  baseText: string | null;
  theirsText: string;
  oursLabel: string;
  theirsLabel: string;
}

export interface ConflictFileContent {
  path: string;
  isBinary: boolean;
  hasBase: boolean;
  hasOurs: boolean;
  hasTheirs: boolean;
  baseContent: string | null;
  oursContent: string | null;
  theirsContent: string | null;
  workingContent: string;
  oursLabel: string;
  theirsLabel: string;
  blocks: ConflictBlock[];
}
