import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppInfo,
  CommandLogEntry,
  CommandOutputEvent,
  CommitDetail,
  ConflictFileContent,
  ConflictState,
  FileDiff,
  GraphCommitRow,
  GraphQuery,
  RebaseCommitItem,
  RebaseStep,
  RepoFsChangedEvent,
  RepoSummary,
  WorkingTreeStatus,
} from "@/types/ipc";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const maybe = err as { message?: string; code?: string };
    if (maybe.message) return maybe.message;
  }
  return "An unexpected error occurred.";
}

export async function pickDirectory(title = "Select folder"): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const result = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof result === "string" ? result : null;
}

export const ipc = {
  getAppInfo: (): Promise<AppInfo> => invoke("get_app_info"),
  openRepo: (path: string): Promise<RepoSummary> => invoke("open_repo", { path }),
  closeRepo: (path: string): Promise<void> => invoke("close_repo", { path }),
  getRepoSummary: (path: string): Promise<RepoSummary> =>
    invoke("get_repo_summary_cmd", { path }),
  initRepo: (path: string, initialBranch?: string): Promise<RepoSummary> =>
    invoke("init_repo", { path, initialBranch: initialBranch || null }),
  cloneRepo: (url: string, destination: string): Promise<RepoSummary> =>
    invoke("clone_repo", { url, destination }),
  gitFetch: (repoPath: string): Promise<RepoSummary> =>
    invoke("git_fetch", { repoPath }),
  gitPull: (repoPath: string): Promise<RepoSummary> =>
    invoke("git_pull", { repoPath }),
  gitPush: (repoPath: string): Promise<RepoSummary> =>
    invoke("git_push", { repoPath }),
  gitCheckout: (repoPath: string, branchName: string): Promise<RepoSummary> =>
    invoke("git_checkout", { repoPath, branchName }),
  getCommandLogs: (): Promise<CommandLogEntry[]> => invoke("get_command_logs"),
  clearCommandLogs: (): Promise<void> => invoke("clear_command_logs"),

  // Phase 2: Commit graph, diffs, surgical staging & daily git
  getCommitGraph: (repoPath: string, query?: GraphQuery): Promise<GraphCommitRow[]> =>
    invoke("get_commit_graph", { repoPath, query: query ?? null }),
  getCommitDetail: (repoPath: string, oid: string): Promise<CommitDetail> =>
    invoke("get_commit_detail", { repoPath, oid }),
  getWorkingStatus: (repoPath: string): Promise<WorkingTreeStatus> =>
    invoke("get_working_status", { repoPath }),
  getWorkingFileDiff: (
    repoPath: string,
    filePath: string,
    staged: boolean,
    ignoreWhitespace: boolean,
  ): Promise<FileDiff> =>
    invoke("get_working_file_diff", { repoPath, filePath, staged, ignoreWhitespace }),
  getCommitFileDiff: (
    repoPath: string,
    oid: string,
    filePath: string,
    ignoreWhitespace: boolean,
  ): Promise<FileDiff> =>
    invoke("get_commit_file_diff", { repoPath, oid, filePath, ignoreWhitespace }),
  getStashDiff: (repoPath: string, stashIndex: number): Promise<FileDiff[]> =>
    invoke("get_stash_diff", { repoPath, stashIndex }),
  commitChanges: (
    repoPath: string,
    message: string,
    amend: boolean,
    sign: boolean,
  ): Promise<RepoSummary> =>
    invoke("commit_changes", { repoPath, message, amend, sign }),
  getLastCommitMessage: (repoPath: string): Promise<string> =>
    invoke("get_last_commit_message", { repoPath }),
  stageFiles: (repoPath: string, paths: string[]): Promise<RepoSummary> =>
    invoke("stage_files", { repoPath, paths }),
  unstageFiles: (repoPath: string, paths: string[]): Promise<RepoSummary> =>
    invoke("unstage_files", { repoPath, paths }),
  stageAll: (repoPath: string): Promise<RepoSummary> =>
    invoke("stage_all", { repoPath }),
  unstageAll: (repoPath: string): Promise<RepoSummary> =>
    invoke("unstage_all", { repoPath }),
  discardFile: (
    repoPath: string,
    filePath: string,
    isUntracked: boolean,
  ): Promise<RepoSummary> => invoke("discard_file", { repoPath, filePath, isUntracked }),
  applyHunkOrLines: (
    repoPath: string,
    filePath: string,
    hunkIndex: number,
    selectedLines: number[] | null,
    mode: "stage" | "unstage" | "discard",
  ): Promise<RepoSummary> =>
    invoke("apply_hunk_or_lines", {
      repoPath,
      filePath,
      hunkIndex,
      selectedLines,
      mode,
    }),
  createBranch: (
    repoPath: string,
    name: string,
    startPoint: string | null,
    checkout: boolean,
  ): Promise<RepoSummary> =>
    invoke("create_branch", { repoPath, name, startPoint, checkout }),
  deleteBranch: (repoPath: string, name: string, force: boolean): Promise<RepoSummary> =>
    invoke("delete_branch", { repoPath, name, force }),
  renameBranch: (
    repoPath: string,
    oldName: string,
    newName: string,
  ): Promise<RepoSummary> => invoke("rename_branch", { repoPath, oldName, newName }),
  mergeBranch: (repoPath: string, branchName: string): Promise<RepoSummary> =>
    invoke("merge_branch", { repoPath, branchName }),
  createTag: (
    repoPath: string,
    name: string,
    targetOid: string | null,
    message: string | null,
  ): Promise<RepoSummary> => invoke("create_tag", { repoPath, name, targetOid, message }),
  deleteTag: (repoPath: string, name: string): Promise<RepoSummary> =>
    invoke("delete_tag", { repoPath, name }),
  createStash: (
    repoPath: string,
    message: string | null,
    includeUntracked: boolean,
    stagedOnly: boolean,
  ): Promise<RepoSummary> =>
    invoke("create_stash", { repoPath, message, includeUntracked, stagedOnly }),
  applyStash: (repoPath: string, index: number): Promise<RepoSummary> =>
    invoke("apply_stash", { repoPath, index }),
  popStash: (repoPath: string, index: number): Promise<RepoSummary> =>
    invoke("pop_stash", { repoPath, index }),
  dropStash: (repoPath: string, index: number): Promise<RepoSummary> =>
    invoke("drop_stash", { repoPath, index }),
  cherryPick: (repoPath: string, oid: string): Promise<RepoSummary> =>
    invoke("cherry_pick", { repoPath, oid }),
  revertCommit: (repoPath: string, oid: string): Promise<RepoSummary> =>
    invoke("revert_commit", { repoPath, oid }),
  resetToCommit: (
    repoPath: string,
    oid: string,
    mode: "soft" | "mixed" | "hard",
  ): Promise<RepoSummary> => invoke("reset_to_commit", { repoPath, oid, mode }),
  getRebaseCommits: (repoPath: string, baseOid: string): Promise<RebaseCommitItem[]> =>
    invoke("get_rebase_commits", { repoPath, baseOid }),
  runInteractiveRebase: (
    repoPath: string,
    baseOid: string,
    steps: RebaseStep[],
  ): Promise<RepoSummary> => invoke("run_interactive_rebase", { repoPath, baseOid, steps }),

  // Phase 3: 3-Way Merge Conflict Resolver
  getConflictState: (repoPath: string): Promise<ConflictState> =>
    invoke("get_conflict_state", { repoPath }),
  getConflictFile: (repoPath: string, filePath: string): Promise<ConflictFileContent> =>
    invoke("get_conflict_file", { repoPath, filePath }),
  resolveConflictFile: (
    repoPath: string,
    filePath: string,
    resolvedContent: string | null,
    deleteFile: boolean,
  ): Promise<RepoSummary> =>
    invoke("resolve_conflict_file", {
      repoPath,
      filePath,
      resolvedContent,
      deleteFile,
    }),
  useConflictSide: (
    repoPath: string,
    filePath: string,
    side: "ours" | "theirs",
  ): Promise<RepoSummary> => invoke("use_conflict_side", { repoPath, filePath, side }),
  continueOperation: (repoPath: string): Promise<RepoSummary> =>
    invoke("continue_operation", { repoPath }),
  abortOperation: (repoPath: string): Promise<RepoSummary> =>
    invoke("abort_operation", { repoPath }),

  onCommandStarted: (cb: (entry: CommandLogEntry) => void): Promise<UnlistenFn> =>
    listen<CommandLogEntry>("git:command-started", (ev) => cb(ev.payload)),
  onCommandOutput: (cb: (ev: CommandOutputEvent) => void): Promise<UnlistenFn> =>
    listen<CommandOutputEvent>("git:command-output", (ev) => cb(ev.payload)),
  onCommandFinished: (cb: (entry: CommandLogEntry) => void): Promise<UnlistenFn> =>
    listen<CommandLogEntry>("git:command-finished", (ev) => cb(ev.payload)),
  onRepoFsChanged: (cb: (ev: RepoFsChangedEvent) => void): Promise<UnlistenFn> =>
    listen<RepoFsChangedEvent>("repo:fs-changed", (ev) => cb(ev.payload)),
};
