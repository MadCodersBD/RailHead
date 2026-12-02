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
    selectChangeFile,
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

  // Keyboard navigation: J / K moves across files, Space stages or unstages selected file
  useEffect(() => {
    const orderedFiles = [
      ...workingStatus.unstaged.map((f) => ({ path: f.path, staged: false })),
      ...workingStatus.staged.map((f) => ({ path: f.path, staged: true })),
    ];
    if (orderedFiles.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "j" || key === "k") {
        const curIdx = orderedFiles.findIndex(
          (item) =>
            item.path === selectedChangeFile?.path && item.staged === selectedChangeFile?.staged,
        );
        const nextIdx =
          key === "j"
            ? Math.min(curIdx + 1, orderedFiles.length - 1)
            : Math.max(curIdx <= 0 ? 0 : curIdx - 1, 0);
        const nextItem = orderedFiles[nextIdx];
        if (nextItem) {
          e.preventDefault();
          void selectChangeFile(repo.path, nextItem);
        }
        return;
      }

      if (e.code === "Space" && selectedChangeFile) {
        e.preventDefault();
        const filePath = selectedChangeFile.path;
        if (selectedChangeFile.staged) {
          void runRepoMutation(repo.path, `Unstaging ${filePath}…`, () =>
            ipc.unstageFiles(repo.path, [filePath]),
          );
        } else {
          void runRepoMutation(repo.path, `Staging ${filePath}…`, () =>
            ipc.stageFiles(repo.path, [filePath]),
          );
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    repo.path,
    runRepoMutation,
    selectChangeFile,
    selectedChangeFile,
    workingStatus.staged,
    workingStatus.unstaged,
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
        repoPath={repo.path}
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
