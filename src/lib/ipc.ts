import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  AvailableUpdate,
  AppInfo,
  CommandLogEntry,
  CommandOutputEvent,
  CommitCiStatus,
  CommitDetail,
  ConflictFileContent,
  ConflictState,
  CreateReleaseInput,
  DeviceFlowPollResult,
  DeviceFlowStart,
  FileBlameResult,
  FileDiff,
  ForgeAuthStatus,
  ForgeKind,
  GraphCommitRow,
  GraphQuery,
  ImageDiffData,
  LocalWorkflowFile,
  PackageInfo,
  RebaseCommitItem,
  RebaseStep,
  ReleaseAsset,
  ReleaseInfo,
  RepoForgeInfo,
  RepoFsChangedEvent,
  RepoSummary,
  WorkflowArtifact,
  WorkflowJob,
  WorkflowRun,
  WorkflowSummary,
  WorkflowTemplate,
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

export async function pickFiles(title = "Select files"): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const result = await open({
    directory: false,
    multiple: true,
    title,
  });
  if (Array.isArray(result)) return result;
  if (typeof result === "string") return [result];
  return [];
}

export async function pickSaveFile(
  defaultPath?: string,
  title = "Save file",
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const result = await save({
    defaultPath,
    title,
  });
  return typeof result === "string" ? result : null;
}

export const ipc = {
  checkForUpdate: (): Promise<AvailableUpdate | null> => invoke("check_for_update"),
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
  rebaseBranch: (repoPath: string, ontoBranch: string): Promise<RepoSummary> =>
    invoke("rebase_branch", { repoPath, ontoBranch }),
  checkoutRemoteBranch: (repoPath: string, remoteBranch: string): Promise<RepoSummary> =>
    invoke("checkout_remote_branch", { repoPath, remoteBranch }),
  pushBranch: (
    repoPath: string,
    branchName: string,
    remote: string | null = null,
    remoteBranch: string | null = null,
  ): Promise<RepoSummary> =>
    invoke("push_branch", { repoPath, branchName, remote, remoteBranch }),
  setUpstream: (
    repoPath: string,
    branchName: string,
    remote: string | null,
    remoteBranch: string | null,
  ): Promise<RepoSummary> =>
    invoke("set_upstream", { repoPath, branchName, remote, remoteBranch }),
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

  // Phase 4 & 5: CI/CD Actions, Releases & Multi-Forge Auth
  detectForgeRepo: (repoPath: string): Promise<RepoForgeInfo | null> =>
    invoke("detect_forge_repo", { repoPath }),
  forgeGetAuthStatus: (): Promise<ForgeAuthStatus> => invoke("forge_get_auth_status"),
  forgeGetAllAuthStatuses: (): Promise<ForgeAuthStatus[]> =>
    invoke("forge_get_all_auth_statuses"),
  forgeSavePat: (token: string): Promise<ForgeAuthStatus> =>
    invoke("forge_save_pat", { token }),
  forgeSaveProviderPat: (
    provider: ForgeKind,
    host: string | null,
    token: string,
  ): Promise<ForgeAuthStatus> =>
    invoke("forge_save_provider_pat", { provider, host, token }),
  forgeStartDeviceFlow: (clientId?: string | null): Promise<DeviceFlowStart> =>
    invoke("forge_start_device_flow", { clientId: clientId ?? null }),
  forgePollDeviceFlow: (
    clientId: string | null,
    deviceCode: string,
  ): Promise<DeviceFlowPollResult> =>
    invoke("forge_poll_device_flow", { clientId, deviceCode }),
  forgeLogout: (): Promise<void> => invoke("forge_logout"),
  forgeLogoutProvider: (provider: ForgeKind): Promise<void> =>
    invoke("forge_logout_provider", { provider }),

  // Phase 5: Image Diff & Git Blame
  getWorkingImageDiff: (
    repoPath: string,
    filePath: string,
    staged: boolean,
  ): Promise<ImageDiffData> =>
    invoke("get_working_image_diff", { repoPath, filePath, staged }),
  getCommitImageDiff: (
    repoPath: string,
    oid: string,
    filePath: string,
  ): Promise<ImageDiffData> =>
    invoke("get_commit_image_diff", { repoPath, oid, filePath }),
  getFileBlame: (
    repoPath: string,
    filePath: string,
    commitOid?: string | null,
  ): Promise<FileBlameResult> =>
    invoke("get_file_blame", { repoPath, filePath, commitOid: commitOid ?? null }),

  forgeListWorkflows: (repoPath: string): Promise<WorkflowSummary[]> =>
    invoke("forge_list_workflows", { repoPath }),
  forgeListRuns: (
    repoPath: string,
    workflowId?: number | null,
    branch?: string | null,
  ): Promise<WorkflowRun[]> =>
    invoke("forge_list_runs", {
      repoPath,
      workflowId: workflowId ?? null,
      branch: branch ?? null,
    }),
  forgeListRunJobs: (repoPath: string, runId: number): Promise<WorkflowJob[]> =>
    invoke("forge_list_run_jobs", { repoPath, runId }),
  forgeGetJobLogs: (repoPath: string, jobId: number): Promise<string> =>
    invoke("forge_get_job_logs", { repoPath, jobId }),
  forgeDispatchWorkflow: (
    repoPath: string,
    workflowId: string,
    gitRef: string,
    inputs: Record<string, string>,
  ): Promise<void> =>
    invoke("forge_dispatch_workflow", { repoPath, workflowId, gitRef, inputs }),
  forgeRerunWorkflow: (repoPath: string, runId: number): Promise<void> =>
    invoke("forge_rerun_workflow", { repoPath, runId }),
  forgeRerunFailedJobs: (repoPath: string, runId: number): Promise<void> =>
    invoke("forge_rerun_failed_jobs", { repoPath, runId }),
  forgeCancelRun: (repoPath: string, runId: number): Promise<void> =>
    invoke("forge_cancel_run", { repoPath, runId }),
  forgeListArtifacts: (repoPath: string, runId: number): Promise<WorkflowArtifact[]> =>
    invoke("forge_list_artifacts", { repoPath, runId }),
  forgeDownloadArtifact: (
    repoPath: string,
    artifactId: number,
    destinationPath: string,
  ): Promise<string> =>
    invoke("forge_download_artifact", { repoPath, artifactId, destinationPath }),
  forgeGetCommitCiStatuses: (repoPath: string): Promise<Record<string, CommitCiStatus>> =>
    invoke("forge_get_commit_ci_statuses", { repoPath }),

  forgeListLocalWorkflows: (repoPath: string): Promise<LocalWorkflowFile[]> =>
    invoke("forge_list_local_workflows", { repoPath }),
  forgeSaveLocalWorkflow: (
    repoPath: string,
    fileName: string,
    content: string,
  ): Promise<LocalWorkflowFile> =>
    invoke("forge_save_local_workflow", { repoPath, fileName, content }),
  forgeGetWorkflowTemplates: (): Promise<WorkflowTemplate[]> =>
    invoke("forge_get_workflow_templates"),

  forgeListReleases: (repoPath: string): Promise<ReleaseInfo[]> =>
    invoke("forge_list_releases", { repoPath }),
  forgeCreateRelease: (repoPath: string, input: CreateReleaseInput): Promise<ReleaseInfo> =>
    invoke("forge_create_release", { repoPath, input }),
  forgeUpdateRelease: (
    repoPath: string,
    releaseId: number,
    input: CreateReleaseInput,
  ): Promise<ReleaseInfo> => invoke("forge_update_release", { repoPath, releaseId, input }),
  forgeDeleteRelease: (repoPath: string, releaseId: number): Promise<void> =>
    invoke("forge_delete_release", { repoPath, releaseId }),
  forgeUploadReleaseAsset: (
    repoPath: string,
    uploadUrl: string,
    filePath: string,
  ): Promise<ReleaseAsset> =>
    invoke("forge_upload_release_asset", { repoPath, uploadUrl, filePath }),
  forgeGenerateReleaseNotes: (
    repoPath: string,
    tagName: string,
    targetCommitish?: string | null,
    previousTagName?: string | null,
  ): Promise<string> =>
    invoke("forge_generate_release_notes", {
      repoPath,
      tagName,
      targetCommitish: targetCommitish ?? null,
      previousTagName: previousTagName ?? null,
    }),
  forgeListPackages: (repoPath: string): Promise<PackageInfo[]> =>
    invoke("forge_list_packages", { repoPath }),

  onCommandStarted: (cb: (entry: CommandLogEntry) => void): Promise<UnlistenFn> =>
    listen<CommandLogEntry>("git:command-started", (ev) => cb(ev.payload)),
  onCommandOutput: (cb: (ev: CommandOutputEvent) => void): Promise<UnlistenFn> =>
    listen<CommandOutputEvent>("git:command-output", (ev) => cb(ev.payload)),
  onCommandFinished: (cb: (entry: CommandLogEntry) => void): Promise<UnlistenFn> =>
    listen<CommandLogEntry>("git:command-finished", (ev) => cb(ev.payload)),
  onRepoFsChanged: (cb: (ev: RepoFsChangedEvent) => void): Promise<UnlistenFn> =>
    listen<RepoFsChangedEvent>("repo:fs-changed", (ev) => cb(ev.payload)),
};
