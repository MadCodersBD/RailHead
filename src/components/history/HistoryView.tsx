import { useVirtualizer } from "@tanstack/react-virtual";
import { CheckCircle2, CircleDot, Loader2, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CommitContextMenu } from "@/components/history/CommitContextMenu";
import { CommitDetailPanel } from "@/components/history/CommitDetailPanel";
import { FilterBar } from "@/components/history/FilterBar";
import { RailGraphSvg } from "@/components/history/RailGraphSvg";
import { ipc } from "@/lib/ipc";
import { useCiStore } from "@/stores/ciStore";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useUiStore } from "@/stores/uiStore";
import type { CommitCiStatus, CommitRefBadge, GraphCommitRow, RepoSummary } from "@/types/ipc";

interface HistoryViewProps {
  repo: RepoSummary;
}

function formatRelativeTime(unixSec: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}d`;
  return new Date(unixSec * 1000).toLocaleDateString();
}

function refBadgeStyle(badge: CommitRefBadge) {
  if (badge.isCurrent || badge.refType === "head") {
    return {
      bg: "var(--accent-subtle)",
      border: "var(--accent-primary)",
      text: "var(--ink-primary)",
    };
  }
  if (badge.refType === "tag") {
    return {
      bg: "var(--sem-warn-subtle)",
      border: "var(--sem-warn)",
      text: "var(--sem-warn)",
    };
  }
  if (badge.refType === "remote") {
    return {
      bg: "var(--bg-elevated)",
      border: "var(--border-strong)",
      text: "var(--ink-secondary)",
    };
  }
  return {
    bg: "var(--sem-added-subtle)",
    border: "var(--sem-added)",
    text: "var(--sem-added)",
  };
}

export function HistoryView({ repo }: HistoryViewProps) {
  const {
    commits,
    selectedCommitOid,
    loadingGraph,
    loadGraph,
    selectCommit,
    runRepoMutation,
  } = useGitDataStore();
  const { setActiveModal, setActiveView } = useUiStore();
  const commitCiMap = useCiStore((s) => s.commitCiByRepo[repo.path]);

  const parentRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{
    commit: GraphCommitRow;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    void loadGraph(repo.path);
  }, [
    loadGraph,
    repo.path,
    repo.headOid,
    repo.localBranches.length,
    repo.remoteBranches.length,
    repo.tags.length,
  ]);

  const maxLanes = useMemo(
    () => commits.reduce((acc, r) => Math.max(acc, r.laneCount), 1),
    [commits],
  );

  const rowVirtualizer = useVirtualizer({
    count: commits.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 30,
    overscan: 12,
  });

  // J / K navigation within History list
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
      if (e.ctrlKey || e.metaKey || e.altKey || commits.length === 0) return;

      const key = e.key.toLowerCase();
      if (key !== "j" && key !== "k") return;

      const curIdx = commits.findIndex((c) => c.oid === selectedCommitOid);
      const nextIdx =
        key === "j"
          ? Math.min(curIdx + 1, commits.length - 1)
          : Math.max(curIdx - 1, 0);
      if (nextIdx >= 0 && commits[nextIdx]) {
        e.preventDefault();
        void selectCommit(repo.path, commits[nextIdx].oid);
        rowVirtualizer.scrollToIndex(nextIdx);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commits, repo.path, rowVirtualizer, selectCommit, selectedCommitOid]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <FilterBar repo={repo} />

      {/* Table header */}
      <div
        className="flex h-6 shrink-0 items-center border-b px-3 text-[11px] font-medium select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-muted)",
        }}
      >
        <div style={{ width: Math.max(maxLanes, 1) * 14 + 28 }} className="shrink-0">
          Graph
        </div>
        <div className="min-w-0 flex-1">Commit</div>
        <div className="w-8 shrink-0 text-center">CI</div>
        <div className="hidden w-32 shrink-0 px-2 sm:block">Author</div>
        <div className="w-16 shrink-0 text-right">Age</div>
        <div className="w-20 shrink-0 text-right">SHA</div>
      </div>

      {/* Virtualized Rail Graph list */}
      <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto">
        {commits.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-xs" style={{ color: "var(--ink-muted)" }}>
            {loadingGraph
              ? "Loading commit history…"
              : "No commits match the current repository or filter."}
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = commits[virtualRow.index];
              const isSelected = row.oid === selectedCommitOid;
              const isHead = repo.headOid === row.oid;
              const ciStatus: CommitCiStatus | undefined = commitCiMap?.[row.oid];

              return (
                <div
                  key={row.oid}
                  role="row"
                  onClick={() => void selectCommit(repo.path, row.oid)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    void selectCommit(repo.path, row.oid);
                    setContextMenu({ commit: row, x: e.clientX, y: e.clientY });
                  }}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    backgroundColor: isSelected ? "var(--accent-subtle)" : "transparent",
                  }}
                  className="flex cursor-pointer items-center border-b border-transparent px-3 text-xs hover:bg-white/[0.03]"
                >
                  <div
                    className="shrink-0"
                    style={{ width: Math.max(maxLanes, 1) * 14 + 28 }}
                  >
                    <RailGraphSvg row={row} isHead={isHead} maxLanes={maxLanes} />
                  </div>

                  <div className="flex min-w-0 flex-1 items-center gap-1.5 pr-2">
                    {row.refs.slice(0, 3).map((badge) => {
                      const style = refBadgeStyle(badge);
                      return (
                        <span
                          key={`${badge.refType}-${badge.name}`}
                          className="font-mono-tabular shrink-0 rounded-[3px] border px-1.5 py-0 text-[10.5px] leading-4 font-medium"
                          style={{
                            backgroundColor: style.bg,
                            borderColor: style.border,
                            color: style.text,
                          }}
                        >
                          {badge.name}
                        </span>
                      );
                    })}
                    <span
                      className="truncate"
                      style={{
                        color: isSelected ? "var(--ink-primary)" : "var(--ink-primary)",
                        fontWeight: isHead ? 600 : 400,
                      }}
                    >
                      {row.summary}
                    </span>
                  </div>

                  <div className="flex w-8 shrink-0 items-center justify-center">
                    {ciStatus && (
                      <button
                        type="button"
                        title={`CI: ${ciStatus.summary} (click to open Actions)`}
                        aria-label={`CI status: ${ciStatus.state}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveView("actions");
                        }}
                        className="rounded p-0.5 hover:bg-white/10"
                      >
                        {ciStatus.state === "success" ? (
                          <CheckCircle2
                            className="h-3.5 w-3.5"
                            style={{ color: "var(--sem-added)" }}
                          />
                        ) : ciStatus.state === "failure" ? (
                          <XCircle
                            className="h-3.5 w-3.5"
                            style={{ color: "var(--sem-removed)" }}
                          />
                        ) : ciStatus.state === "pending" ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            style={{ color: "var(--accent-primary)" }}
                          />
                        ) : (
                          <CircleDot
                            className="h-3.5 w-3.5"
                            style={{ color: "var(--ink-muted)" }}
                          />
                        )}
                      </button>
                    )}
                  </div>

                  <div
                    className="hidden w-32 shrink-0 truncate px-2 sm:block"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    {row.authorName}
                  </div>
                  <div
                    className="font-mono-tabular w-16 shrink-0 text-right text-[11px]"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {formatRelativeTime(row.authorTime)}
                  </div>
                  <div
                    className="font-mono-tabular w-20 shrink-0 text-right text-[11.5px]"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    {row.shortOid}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <CommitDetailPanel repoPath={repo.path} />

      {contextMenu && (
        <CommitContextMenu
          commit={contextMenu.commit}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onCheckout={(oid) =>
            void runRepoMutation(repo.path, `Checking out ${oid.slice(0, 7)}…`, () =>
              ipc.gitCheckout(repo.path, oid),
            )
          }
          onCreateBranch={(oid) =>
            setActiveModal({ type: "branch-create", startPoint: oid })
          }
          onCreateTag={(oid) =>
            setActiveModal({ type: "tag-create", targetOid: oid })
          }
          onCherryPick={(oid) =>
            void runRepoMutation(repo.path, `Cherry-picking ${oid.slice(0, 7)}…`, () =>
              ipc.cherryPick(repo.path, oid),
            )
          }
          onRevert={(oid) =>
            void runRepoMutation(repo.path, `Reverting ${oid.slice(0, 7)}…`, () =>
              ipc.revertCommit(repo.path, oid),
            )
          }
          onReset={(c) =>
            setActiveModal({
              type: "reset-confirm",
              oid: c.oid,
              shortOid: c.shortOid,
              summary: c.summary,
            })
          }
          onInteractiveRebase={(c) =>
            setActiveModal({
              type: "interactive-rebase",
              baseOid: c.oid,
              baseShortOid: c.shortOid,
            })
          }
        />
      )}
    </div>
  );
}
