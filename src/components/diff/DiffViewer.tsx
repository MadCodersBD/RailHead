import { Columns2, History, Rows3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BlameModal } from "@/components/diff/BlameModal";
import { ImageDiffViewer } from "@/components/diff/ImageDiffViewer";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useUiStore } from "@/stores/uiStore";
import type { DiffHunk, DiffLine, FileBlameResult, FileDiff, ImageDiffData } from "@/types/ipc";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"]);

function isImageFile(path: string): boolean {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return false;
  return IMAGE_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}

interface DiffViewerProps {
  diff: FileDiff | null;
  diffMode: "unified" | "split";
  onChangeDiffMode: (mode: "unified" | "split") => void;
  ignoreWhitespace: boolean;
  onToggleWhitespace: () => void;
  repoPath?: string;
  commitOid?: string | null;
  interactive?: boolean;
  isStaged?: boolean;
  loading?: boolean;
  onHunkAction?: (
    hunkIndex: number,
    mode: "stage" | "unstage" | "discard",
    selectedLines?: number[],
  ) => void;
}

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

function pairSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const cur = lines[i];
    if (cur.origin === " ") {
      rows.push({ left: cur, right: cur });
      i += 1;
    } else if (cur.origin === "-") {
      const delBlock: DiffLine[] = [];
      while (i < lines.length && lines[i].origin === "-") {
        delBlock.push(lines[i]);
        i += 1;
      }
      const addBlock: DiffLine[] = [];
      while (i < lines.length && lines[i].origin === "+") {
        addBlock.push(lines[i]);
        i += 1;
      }
      const maxLen = Math.max(delBlock.length, addBlock.length);
      for (let j = 0; j < maxLen; j++) {
        rows.push({ left: delBlock[j] ?? null, right: addBlock[j] ?? null });
      }
    } else {
      rows.push({ left: null, right: cur });
      i += 1;
    }
  }
  return rows;
}

function lineRowColors(origin: string): { bg: string; text: string } {
  if (origin === "+") {
    return { bg: "var(--sem-added-subtle)", text: "var(--sem-added)" };
  }
  if (origin === "-") {
    return { bg: "var(--sem-removed-subtle)", text: "var(--sem-removed)" };
  }
  return { bg: "transparent", text: "var(--ink-primary)" };
}

export function DiffViewer({
  diff,
  diffMode,
  onChangeDiffMode,
  ignoreWhitespace,
  onToggleWhitespace,
  repoPath,
  commitOid,
  interactive = false,
  isStaged = false,
  loading = false,
  onHunkAction,
}: DiffViewerProps) {
  // Selected line indices keyed by hunkIndex -> Set<lineIndex>
  const [selectedByHunk, setSelectedByHunk] = useState<Record<number, number[]>>({});
  const [imageDiff, setImageDiff] = useState<ImageDiffData | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);

  const [blameOpen, setBlameOpen] = useState(false);
  const [blameResult, setBlameResult] = useState<FileBlameResult | null>(null);
  const [loadingBlame, setLoadingBlame] = useState(false);
  const [blameError, setBlameError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedByHunk({});
  }, [diff?.path, isStaged]);

  useEffect(() => {
    if (!diff || !diff.isBinary || !isImageFile(diff.path) || !repoPath || !isTauriRuntime()) {
      setImageDiff(null);
      setLoadingImage(false);
      return;
    }

    let cancelled = false;
    setLoadingImage(true);
    const req = commitOid
      ? ipc.getCommitImageDiff(repoPath, commitOid, diff.path)
      : ipc.getWorkingImageDiff(repoPath, diff.path, isStaged);

    void req
      .then((res) => {
        if (!cancelled) {
          setImageDiff(res);
          setLoadingImage(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setImageDiff(null);
          setLoadingImage(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [commitOid, diff?.isBinary, diff?.path, isStaged, repoPath]);

  const handleOpenBlame = async () => {
    if (!diff || !repoPath) return;
    setBlameOpen(true);
    setBlameError(null);
    if (!isTauriRuntime()) return;
    setLoadingBlame(true);
    try {
      const res = await ipc.getFileBlame(repoPath, diff.path, commitOid ?? null);
      setBlameResult(res);
      setLoadingBlame(false);
    } catch (err) {
      setBlameError(extractErrorMessage(err));
      setLoadingBlame(false);
    }
  };

  const splitHunks = useMemo(() => {
    if (!diff || diffMode !== "split") return [];
    return diff.hunks.map((h) => ({ hunk: h, rows: pairSplitRows(h.lines) }));
  }, [diff, diffMode]);

  const toggleLineSelection = (hunk: DiffHunk, line: DiffLine) => {
    if (!interactive || diff?.isUntracked || line.origin === " ") return;
    setSelectedByHunk((prev) => {
      const existing = prev[hunk.index] ?? [];
      const has = existing.includes(line.lineIndex);
      const next = has
        ? existing.filter((idx) => idx !== line.lineIndex)
        : [...existing, line.lineIndex].sort((a, b) => a - b);
      return { ...prev, [hunk.index]: next };
    });
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs" style={{ color: "var(--ink-muted)" }}>
        Loading diff…
      </div>
    );
  }

  if (!diff) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs" style={{ color: "var(--ink-muted)" }}>
        Select a file to inspect its diff.
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-canvas)" }}>
      {/* Header toolbar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-xs select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="font-mono-tabular truncate font-medium" style={{ color: "var(--ink-primary)" }}>
            {diff.oldPath ? `${diff.oldPath} → ${diff.path}` : diff.path}
          </span>
          {!diff.isBinary && (
            <span className="font-mono-tabular shrink-0 text-[11px]">
              <span style={{ color: "var(--sem-added)" }}>+{diff.additions}</span>{" "}
              <span style={{ color: "var(--sem-removed)" }}>-{diff.deletions}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {repoPath && !diff.isBinary && !diff.isUntracked && (
            <button
              type="button"
              onClick={() => void handleOpenBlame()}
              className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--ink-secondary)",
              }}
            >
              <History className="h-3 w-3" />
              <span>Blame</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleWhitespace}
            className="rounded-[4px] border px-2 py-1 text-[11px]"
            style={{
              backgroundColor: ignoreWhitespace ? "var(--accent-subtle)" : "transparent",
              borderColor: ignoreWhitespace ? "var(--accent-primary)" : "var(--border-hairline)",
              color: ignoreWhitespace ? "var(--ink-primary)" : "var(--ink-secondary)",
            }}
          >
            Ignore whitespace
          </button>

          <div
            className="flex overflow-hidden rounded-[4px] border"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <button
              type="button"
              onClick={() => onChangeDiffMode("unified")}
              title="Unified diff"
              className="flex items-center gap-1 px-2 py-1 text-[11px]"
              style={{
                backgroundColor: diffMode === "unified" ? "var(--bg-elevated)" : "transparent",
                color: diffMode === "unified" ? "var(--ink-primary)" : "var(--ink-secondary)",
              }}
            >
              <Rows3 className="h-3 w-3" />
              <span>Unified</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeDiffMode("split")}
              title="Side-by-side split diff"
              className="flex items-center gap-1 border-l px-2 py-1 text-[11px]"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: diffMode === "split" ? "var(--bg-elevated)" : "transparent",
                color: diffMode === "split" ? "var(--ink-primary)" : "var(--ink-secondary)",
              }}
            >
              <Columns2 className="h-3 w-3" />
              <span>Split</span>
            </button>
          </div>
        </div>
      </div>

      {/* Diff body */}
      <div className="font-mono-tabular flex-1 overflow-auto text-[12px] leading-[1.55]">
        {diff.isBinary ? (
          isImageFile(diff.path) ? (
            loadingImage ? (
              <div className="p-6 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
                Loading image diff…
              </div>
            ) : imageDiff ? (
              <ImageDiffViewer imageDiff={imageDiff} />
            ) : (
              <div className="p-6 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
                Binary image file modified — preview unavailable.
              </div>
            )
          ) : (
            <div className="p-6 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              Binary file modified — text diff is unavailable.
            </div>
          )
        ) : diff.hunks.length === 0 ? (
          <div className="p-6 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
            No textual differences (file may be empty or whitespace-only).
          </div>
        ) : diffMode === "unified" ? (
          <div className="min-w-full">
            {diff.hunks.map((hunk) => {
              const selected = selectedByHunk[hunk.index] ?? [];
              return (
                <section key={hunk.index} className="border-b" style={{ borderColor: "var(--border-hairline)" }}>
                  <HunkHeaderBar
                    hunk={hunk}
                    interactive={interactive}
                    isStaged={isStaged}
                    isUntracked={diff.isUntracked}
                    selectedCount={selected.length}
                    onClearSelection={() =>
                      setSelectedByHunk((prev) => ({ ...prev, [hunk.index]: [] }))
                    }
                    onAction={(mode, useSelected) =>
                      onHunkAction?.(
                        hunk.index,
                        mode,
                        useSelected && selected.length > 0 ? selected : undefined,
                      )
                    }
                  />
                  <div>
                    {hunk.lines.map((line) => {
                      const colors = lineRowColors(line.origin);
                      const isSel = selected.includes(line.lineIndex);
                      const selectable = interactive && !diff.isUntracked && line.origin !== " ";
                      return (
                        <div
                          key={line.lineIndex}
                          onClick={() => toggleLineSelection(hunk, line)}
                          className={`flex items-stretch ${selectable ? "cursor-pointer hover:brightness-110" : ""}`}
                          style={{
                            backgroundColor: isSel ? "var(--accent-subtle)" : colors.bg,
                          }}
                        >
                          <span
                            className="w-11 shrink-0 border-r px-1.5 text-right select-none"
                            style={{
                              borderColor: "var(--border-hairline)",
                              color: "var(--ink-muted)",
                            }}
                          >
                            {line.oldLineno ?? ""}
                          </span>
                          <span
                            className="w-11 shrink-0 border-r px-1.5 text-right select-none"
                            style={{
                              borderColor: "var(--border-hairline)",
                              color: "var(--ink-muted)",
                            }}
                          >
                            {line.newLineno ?? ""}
                          </span>
                          <span
                            className="w-5 shrink-0 text-center font-semibold select-none"
                            style={{ color: colors.text }}
                          >
                            {line.origin}
                          </span>
                          <pre className="flex-1 px-2 whitespace-pre" style={{ color: "var(--ink-primary)" }}>
                            {line.content}
                          </pre>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="min-w-full">
            {splitHunks.map(({ hunk, rows }) => {
              const selected = selectedByHunk[hunk.index] ?? [];
              return (
                <section key={hunk.index} className="border-b" style={{ borderColor: "var(--border-hairline)" }}>
                  <HunkHeaderBar
                    hunk={hunk}
                    interactive={interactive}
                    isStaged={isStaged}
                    isUntracked={diff.isUntracked}
                    selectedCount={selected.length}
                    onClearSelection={() =>
                      setSelectedByHunk((prev) => ({ ...prev, [hunk.index]: [] }))
                    }
                    onAction={(mode, useSelected) =>
                      onHunkAction?.(
                        hunk.index,
                        mode,
                        useSelected && selected.length > 0 ? selected : undefined,
                      )
                    }
                  />
                  <div>
                    {rows.map((pair, idx) => {
                      const leftColors = pair.left
                        ? lineRowColors(pair.left.origin)
                        : { bg: "var(--bg-surface)", text: "var(--ink-muted)" };
                      const rightColors = pair.right
                        ? lineRowColors(pair.right.origin)
                        : { bg: "var(--bg-surface)", text: "var(--ink-muted)" };
                      const leftSel = pair.left ? selected.includes(pair.left.lineIndex) : false;
                      const rightSel = pair.right ? selected.includes(pair.right.lineIndex) : false;

                      return (
                        <div key={idx} className="grid grid-cols-2">
                          <div
                            onClick={() => pair.left && toggleLineSelection(hunk, pair.left)}
                            className="flex min-w-0 border-r"
                            style={{
                              borderColor: "var(--border-hairline)",
                              backgroundColor: leftSel ? "var(--accent-subtle)" : leftColors.bg,
                            }}
                          >
                            <span
                              className="w-10 shrink-0 border-r px-1 text-right select-none"
                              style={{
                                borderColor: "var(--border-hairline)",
                                color: "var(--ink-muted)",
                              }}
                            >
                              {pair.left?.oldLineno ?? ""}
                            </span>
                            <pre className="min-w-0 flex-1 overflow-x-hidden px-2 text-ellipsis whitespace-pre">
                              {pair.left?.content ?? ""}
                            </pre>
                          </div>

                          <div
                            onClick={() => pair.right && toggleLineSelection(hunk, pair.right)}
                            className="flex min-w-0"
                            style={{
                              backgroundColor: rightSel ? "var(--accent-subtle)" : rightColors.bg,
                            }}
                          >
                            <span
                              className="w-10 shrink-0 border-r px-1 text-right select-none"
                              style={{
                                borderColor: "var(--border-hairline)",
                                color: "var(--ink-muted)",
                              }}
                            >
                              {pair.right?.newLineno ?? ""}
                            </span>
                            <pre className="min-w-0 flex-1 overflow-x-hidden px-2 text-ellipsis whitespace-pre">
                              {pair.right?.content ?? ""}
                            </pre>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      <BlameModal
        open={blameOpen}
        blame={blameResult}
        loading={loadingBlame}
        error={blameError}
        onClose={() => setBlameOpen(false)}
        onJumpToCommit={(oid) => {
          setBlameOpen(false);
          if (!repoPath) return;
          useUiStore.getState().setActiveView("history");
          void useGitDataStore.getState().selectCommit(repoPath, oid);
        }}
      />
    </div>
  );
}

interface HunkHeaderBarProps {
  hunk: DiffHunk;
  interactive: boolean;
  isStaged: boolean;
  isUntracked: boolean;
  selectedCount: number;
  onClearSelection: () => void;
  onAction: (mode: "stage" | "unstage" | "discard", useSelected: boolean) => void;
}

function HunkHeaderBar({
  hunk,
  interactive,
  isStaged,
  isUntracked,
  selectedCount,
  onClearSelection,
  onAction,
}: HunkHeaderBarProps) {
  return (
    <div
      className="flex items-center justify-between gap-2 border-y px-3 py-1 text-[11px] select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
        color: "var(--ink-secondary)",
      }}
    >
      <span className="truncate">{hunk.header}</span>

      {interactive && !isUntracked && (
        <div className="flex shrink-0 items-center gap-1.5">
          {selectedCount > 0 && (
            <>
              <button
                type="button"
                onClick={() => onAction(isStaged ? "unstage" : "stage", true)}
                className="rounded px-2 py-0.5 font-medium text-white"
                style={{ backgroundColor: "var(--accent-primary)" }}
              >
                {isStaged
                  ? `Unstage ${selectedCount} line${selectedCount > 1 ? "s" : ""}`
                  : `Stage ${selectedCount} line${selectedCount > 1 ? "s" : ""}`}
              </button>
              <button
                type="button"
                onClick={onClearSelection}
                className="rounded border px-1.5 py-0.5"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                Clear
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onAction(isStaged ? "unstage" : "stage", false)}
            className="rounded border px-2 py-0.5 font-medium hover:bg-white/5"
            style={{
              borderColor: "var(--border-hairline)",
              color: "var(--ink-primary)",
            }}
          >
            {isStaged ? "Unstage hunk" : "Stage hunk"}
          </button>

          {!isStaged && (
            <button
              type="button"
              onClick={() => onAction("discard", false)}
              className="rounded border px-2 py-0.5 hover:bg-white/5"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--sem-removed)",
              }}
            >
              Discard hunk
            </button>
          )}
        </div>
      )}
    </div>
  );
}
