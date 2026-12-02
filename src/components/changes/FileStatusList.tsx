import { Check, ChevronDown, ChevronRight, Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useUiStore } from "@/stores/uiStore";
import type { FileStatusItem } from "@/types/ipc";

interface FileStatusListProps {
  repoPath: string;
}

function statusLetterColor(code: string): string {
  if (code === "A" || code === "?") return "var(--sem-added)";
  if (code === "D") return "var(--sem-removed)";
  if (code === "U") return "var(--sem-removed)";
  return "var(--sem-warn)";
}

export function FileStatusList({ repoPath }: FileStatusListProps) {
  const {
    workingStatus,
    selectedChangeFile,
    selectChangeFile,
    runRepoMutation,
  } = useGitDataStore();
  const { setActiveView } = useUiStore();

  const [unstagedOpen, setUnstagedOpen] = useState(true);
  const [stagedOpen, setStagedOpen] = useState(true);

  const flatFiles: Array<{ item: FileStatusItem; staged: boolean }> = [
    ...workingStatus.unstaged.map((item) => ({ item, staged: false })),
    ...workingStatus.staged.map((item) => ({ item, staged: true })),
  ];

  // J/K file navigation & Space to stage/unstage selected file
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || flatFiles.length === 0) return;

      const key = e.key.toLowerCase();
      if (key === "j" || key === "k") {
        const curIdx = flatFiles.findIndex(
          (f) =>
            f.item.path === selectedChangeFile?.path &&
            f.staged === selectedChangeFile?.staged,
        );
        const nextIdx =
          key === "j"
            ? Math.min(curIdx + 1, flatFiles.length - 1)
            : Math.max(curIdx - 1, 0);
        const next = flatFiles[nextIdx];
        if (next) {
          e.preventDefault();
          void selectChangeFile(repoPath, { path: next.item.path, staged: next.staged });
        }
      } else if (e.key === " " && selectedChangeFile) {
        e.preventDefault();
        if (selectedChangeFile.staged) {
          void runRepoMutation(repoPath, `Unstaging ${selectedChangeFile.path}…`, () =>
            ipc.unstageFiles(repoPath, [selectedChangeFile.path]),
          );
        } else {
          void runRepoMutation(repoPath, `Staging ${selectedChangeFile.path}…`, () =>
            ipc.stageFiles(repoPath, [selectedChangeFile.path]),
          );
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flatFiles, repoPath, runRepoMutation, selectChangeFile, selectedChangeFile]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto select-none">
      {workingStatus.conflicted.length > 0 && (
        <div
          className="flex items-center justify-between border-b px-3 py-2 text-xs"
          style={{
            backgroundColor: "var(--sem-removed-subtle)",
            borderColor: "var(--sem-removed)",
            color: "var(--ink-primary)",
          }}
        >
          <span>{workingStatus.conflicted.length} conflicted file(s)</span>
          <button
            type="button"
            onClick={() => setActiveView("merge")}
            className="rounded px-2 py-0.5 text-[11px] font-medium text-white"
            style={{ backgroundColor: "var(--sem-removed)" }}
          >
            Resolve
          </button>
        </div>
      )}

      {/* Unstaged section */}
      <div className="border-b" style={{ borderColor: "var(--border-hairline)" }}>
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setUnstagedOpen((o) => !o)}
            className="flex items-center gap-1 text-xs font-medium"
            style={{ color: "var(--ink-secondary)" }}
          >
            {unstagedOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Unstaged ({workingStatus.unstaged.length})</span>
          </button>

          {workingStatus.unstaged.length > 0 && (
            <button
              type="button"
              onClick={() =>
                void runRepoMutation(repoPath, "Staging all changes…", () =>
                  ipc.stageAll(repoPath),
                )
              }
              className="rounded px-1.5 py-0.5 text-[11px] hover:bg-white/10"
              style={{ color: "var(--accent-primary)" }}
            >
              Stage all
            </button>
          )}
        </div>

        {unstagedOpen && (
          <div className="space-y-0.5 px-1.5 pb-1.5">
            {workingStatus.unstaged.length === 0 ? (
              <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                No unstaged changes
              </p>
            ) : (
              workingStatus.unstaged.map((item) => {
                const isSelected =
                  selectedChangeFile?.path === item.path && !selectedChangeFile.staged;
                return (
                  <div
                    key={`u-${item.path}`}
                    onClick={() =>
                      void selectChangeFile(repoPath, { path: item.path, staged: false })
                    }
                    className="group flex cursor-pointer items-center justify-between gap-1.5 rounded-[4px] px-2 py-1 text-xs"
                    style={{
                      backgroundColor: isSelected ? "var(--accent-subtle)" : "transparent",
                      color: isSelected ? "var(--ink-primary)" : "var(--ink-secondary)",
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="font-mono-tabular w-3 shrink-0 text-[11px] font-semibold"
                        style={{ color: statusLetterColor(item.statusCode) }}
                      >
                        {item.statusCode}
                      </span>
                      <span className="truncate" title={item.path}>
                        {item.path}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                      <button
                        type="button"
                        title="Discard file changes"
                        aria-label={`Discard ${item.path}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void runRepoMutation(repoPath, `Discarding ${item.path}…`, () =>
                            ipc.discardFile(repoPath, item.path, item.untracked),
                          );
                        }}
                        className="rounded p-0.5 hover:bg-white/10"
                        style={{ color: "var(--sem-removed)" }}
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Stage file"
                        aria-label={`Stage ${item.path}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void runRepoMutation(repoPath, `Staging ${item.path}…`, () =>
                            ipc.stageFiles(repoPath, [item.path]),
                          );
                        }}
                        className="rounded p-0.5 hover:bg-white/10"
                        style={{ color: "var(--sem-added)" }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Staged section */}
      <div>
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setStagedOpen((o) => !o)}
            className="flex items-center gap-1 text-xs font-medium"
            style={{ color: "var(--ink-secondary)" }}
          >
            {stagedOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Staged ({workingStatus.staged.length})</span>
          </button>

          {workingStatus.staged.length > 0 && (
            <button
              type="button"
              onClick={() =>
                void runRepoMutation(repoPath, "Unstaging all changes…", () =>
                  ipc.unstageAll(repoPath),
                )
              }
              className="rounded px-1.5 py-0.5 text-[11px] hover:bg-white/10"
              style={{ color: "var(--ink-secondary)" }}
            >
              Unstage all
            </button>
          )}
        </div>

        {stagedOpen && (
          <div className="space-y-0.5 px-1.5 pb-2">
            {workingStatus.staged.length === 0 ? (
              <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Nothing staged
              </p>
            ) : (
              workingStatus.staged.map((item) => {
                const isSelected =
                  selectedChangeFile?.path === item.path && selectedChangeFile.staged;
                return (
                  <div
                    key={`s-${item.path}`}
                    onClick={() =>
                      void selectChangeFile(repoPath, { path: item.path, staged: true })
                    }
                    className="group flex cursor-pointer items-center justify-between gap-1.5 rounded-[4px] px-2 py-1 text-xs"
                    style={{
                      backgroundColor: isSelected ? "var(--accent-subtle)" : "transparent",
                      color: isSelected ? "var(--ink-primary)" : "var(--ink-secondary)",
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Check
                        className="h-3 w-3 shrink-0"
                        style={{ color: "var(--sem-added)" }}
                      />
                      <span
                        className="font-mono-tabular w-3 shrink-0 text-[11px] font-semibold"
                        style={{ color: statusLetterColor(item.statusCode) }}
                      >
                        {item.statusCode}
                      </span>
                      <span className="truncate" title={item.path}>
                        {item.path}
                      </span>
                    </div>

                    <button
                      type="button"
                      title="Unstage file"
                      aria-label={`Unstage ${item.path}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void runRepoMutation(repoPath, `Unstaging ${item.path}…`, () =>
                          ipc.unstageFiles(repoPath, [item.path]),
                        );
                      }}
                      className="rounded p-0.5 opacity-80 hover:bg-white/10 group-hover:opacity-100"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
