import { useEffect } from "react";
import { CommitComposer } from "@/components/changes/CommitComposer";
import { FileStatusList } from "@/components/changes/FileStatusList";
import { DiffViewer } from "@/components/diff/DiffViewer";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { RepoSummary } from "@/types/ipc";

interface ChangesViewProps {
  repo: RepoSummary;
}

export function ChangesView({ repo }: ChangesViewProps) {
  const {
    workingStatus,
    selectedChangeFile,
    workingFileDiff,
    diffMode,
    ignoreWhitespace,
    loadingDiff,
    setDiffMode,
    toggleIgnoreWhitespace,
    loadWorkingStatus,
    runRepoMutation,
  } = useGitDataStore();

  useEffect(() => {
    void loadWorkingStatus(repo.path);
  }, [
    loadWorkingStatus,
    repo.path,
    repo.changedCount,
    repo.stagedCount,
    repo.unstagedCount,
    repo.untrackedCount,
  ]);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left pane: Unstaged / Staged files + Commit Composer */}
      <div
        className="flex w-[300px] shrink-0 flex-col overflow-hidden border-r"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <FileStatusList repoPath={repo.path} />
        <CommitComposer
          repoPath={repo.path}
          stagedCount={workingStatus.staged.length}
        />
      </div>

      {/* Right pane: Interactive Hunk & Line Diff Viewer */}
      <DiffViewer
        diff={workingFileDiff}
        diffMode={diffMode}
        onChangeDiffMode={setDiffMode}
        ignoreWhitespace={ignoreWhitespace}
        onToggleWhitespace={toggleIgnoreWhitespace}
        interactive
        isStaged={selectedChangeFile?.staged ?? false}
        loading={loadingDiff}
        onHunkAction={(hunkIndex, mode, selectedLines) => {
          if (!selectedChangeFile) return;
          void runRepoMutation(
            repo.path,
            mode === "stage"
              ? "Staging patch…"
              : mode === "unstage"
                ? "Unstaging patch…"
                : "Discarding hunk…",
            () =>
              ipc.applyHunkOrLines(
                repo.path,
                selectedChangeFile.path,
                hunkIndex,
                selectedLines ?? null,
                mode,
              ),
          );
        }}
      />
    </div>
  );
}
