import { GitMerge } from "lucide-react";
import { useEffect } from "react";
import { ConflictBanner } from "@/components/merge/ConflictBanner";
import { ConflictFileList } from "@/components/merge/ConflictFileList";
import { ThreeWayMergeEditor } from "@/components/merge/ThreeWayMergeEditor";
import { useMergeStore } from "@/stores/mergeStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { RepoSummary } from "@/types/ipc";

interface MergeViewProps {
  repo: RepoSummary;
}

export function MergeView({ repo }: MergeViewProps) {
  const {
    conflictState,
    selectedFilePath,
    loadingState,
    loadConflictState,
    selectConflictFile,
    continueOp,
    abortOp,
  } = useMergeStore();
  const { setActiveView } = useUiStore();
  const { pendingSyncByRepo, cancelPendingSync } = useRepoStore();
  const syncPushHeld = Boolean(pendingSyncByRepo[repo.path]);

  useEffect(() => {
    void loadConflictState(repo.path);
  }, [loadConflictState, repo.path, repo.conflictedCount, repo.inProgressState]);

  const hasActiveOp =
    Boolean(conflictState?.inProgress) ||
    (conflictState?.conflictedFiles.length ?? 0) > 0 ||
    repo.conflictedCount > 0 ||
    Boolean(repo.inProgressState);

  if (loadingState && !conflictState) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs" style={{ color: "var(--ink-muted)" }}>
        Inspecting repository conflict state…
      </div>
    );
  }

  if (!hasActiveOp) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="max-w-md space-y-3 text-center">
          <GitMerge className="mx-auto h-7 w-7" style={{ color: "var(--ink-muted)" }} />
          <h2 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
            No merge conflicts in progress
          </h2>
          <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
            When a merge, rebase, cherry-pick, or revert produces conflicts, Railhead automatically extracts Base, Ours, and Theirs stages here.
          </p>
          <div className="flex justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setActiveView("history")}
              className="rounded-[4px] border px-3 py-1.5 text-xs"
              style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
            >
              Back to History
            </button>
            <button
              type="button"
              onClick={() => setActiveView("changes")}
              className="rounded-[4px] border px-3 py-1.5 text-xs"
              style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
            >
              Working Changes
            </button>
          </div>
        </div>
      </div>
    );
  }

  const conflictedFiles = conflictState?.conflictedFiles ?? [];
  const resolvedFiles = conflictState?.resolvedFiles ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ConflictBanner
        inProgress={conflictState?.inProgress ?? repo.inProgressState}
        oursLabel={conflictState?.oursLabel ?? repo.headBranch ?? "HEAD"}
        theirsLabel={conflictState?.theirsLabel ?? "incoming"}
        conflictedCount={conflictedFiles.length}
        resolvedCount={resolvedFiles.length}
        syncPushHeld={syncPushHeld}
        onCancelHeldPush={() => cancelPendingSync(repo.path)}
        onContinue={() => void continueOp(repo.path)}
        onAbort={() => void abortOp(repo.path)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ConflictFileList
          conflictedFiles={conflictedFiles}
          resolvedFiles={resolvedFiles}
          selectedFilePath={selectedFilePath}
          onSelectFile={(path) => void selectConflictFile(repo.path, path)}
        />
        <ThreeWayMergeEditor repoPath={repo.path} />
      </div>
    </div>
  );
}
