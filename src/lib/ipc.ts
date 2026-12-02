import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppInfo,
  CommandLogEntry,
  CommandOutputEvent,
  RepoFsChangedEvent,
  RepoSummary,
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

  onCommandStarted: (cb: (entry: CommandLogEntry) => void): Promise<UnlistenFn> =>
    listen<CommandLogEntry>("git:command-started", (ev) => cb(ev.payload)),
  onCommandOutput: (cb: (ev: CommandOutputEvent) => void): Promise<UnlistenFn> =>
    listen<CommandOutputEvent>("git:command-output", (ev) => cb(ev.payload)),
  onCommandFinished: (cb: (entry: CommandLogEntry) => void): Promise<UnlistenFn> =>
    listen<CommandLogEntry>("git:command-finished", (ev) => cb(ev.payload)),
  onRepoFsChanged: (cb: (ev: RepoFsChangedEvent) => void): Promise<UnlistenFn> =>
    listen<RepoFsChangedEvent>("repo:fs-changed", (ev) => cb(ev.payload)),
};
