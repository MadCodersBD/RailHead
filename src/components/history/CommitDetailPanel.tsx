import { Copy, GitBranch, Tag } from "lucide-react";
import { DiffViewer } from "@/components/diff/DiffViewer";
import { ipc } from "@/lib/ipc";
import { useCiStore } from "@/stores/ciStore";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useUiStore } from "@/stores/uiStore";

interface CommitDetailPanelProps {
  repoPath: string;
}

function statusBadgeColor(status: string): string {
  if (status === "A") return "var(--sem-added)";
  if (status === "D") return "var(--sem-removed)";
  if (status === "R") return "var(--accent-primary)";
  return "var(--sem-warn)";
}

export function CommitDetailPanel({ repoPath }: CommitDetailPanelProps) {
  const {
    commitDetail,
    selectedCommitFile,
    commitFileDiff,
    loadingDetail,
    diffMode,
    ignoreWhitespace,
    setDiffMode,
    toggleIgnoreWhitespace,
    selectCommitFile,
    runRepoMutation,
  } = useGitDataStore();
  const { setActiveModal, setActiveView } = useUiStore();
  const commitCi = useCiStore((s) =>
    commitDetail ? s.commitCiByRepo[repoPath]?.[commitDetail.oid] : undefined,
  );

  if (loadingDetail) {
    return (
      <div
        className="flex h-72 shrink-0 items-center justify-center border-t text-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-muted)",
        }}
      >
        Loading commit details…
      </div>
    );
  }

  if (!commitDetail) {
    return (
      <div
        className="flex h-64 shrink-0 items-center justify-center border-t text-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-muted)",
        }}
      >
        Select a commit to inspect changed files and diffs.
      </div>
    );
  }

  const formattedDate = new Date(commitDetail.authorTime * 1000).toLocaleString();

  return (
    <div
      className="flex h-[42%] min-h-[220px] shrink-0 flex-col border-t"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      {/* Commit header */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="font-mono-tabular rounded px-1.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--accent-subtle)",
                color: "var(--accent-primary)",
              }}
            >
              {commitDetail.shortOid}
            </span>
            <h2 className="truncate text-[13px] font-semibold" style={{ color: "var(--ink-primary)" }}>
              {commitDetail.summary}
            </h2>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px]" style={{ color: "var(--ink-secondary)" }}>
            <span>
              {commitDetail.authorName} &lt;{commitDetail.authorEmail}&gt;
            </span>
            <span>•</span>
            <span className="font-mono-tabular">{formattedDate}</span>
            {commitCi && (
              <>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => setActiveView("actions")}
                  className="rounded px-1.5 py-0 text-[11px] font-medium hover:underline"
                  style={{
                    backgroundColor:
                      commitCi.state === "success"
                        ? "var(--sem-added-subtle)"
                        : commitCi.state === "failure"
                          ? "var(--sem-removed-subtle)"
                          : "var(--accent-subtle)",
                    color:
                      commitCi.state === "success"
                        ? "var(--sem-added)"
                        : commitCi.state === "failure"
                          ? "var(--sem-removed)"
                          : "var(--accent-primary)",
                  }}
                >
                  CI: {commitCi.summary}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() =>
              void runRepoMutation(repoPath, `Checking out ${commitDetail.shortOid}…`, () =>
                ipc.gitCheckout(repoPath, commitDetail.oid),
              )
            }
            className="rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
          >
            Checkout
          </button>
          <button
            type="button"
            onClick={() =>
              setActiveModal({ type: "branch-create", startPoint: commitDetail.oid })
            }
            className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
          >
            <GitBranch className="h-3 w-3" />
            <span>Branch</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setActiveModal({ type: "tag-create", targetOid: commitDetail.oid })
            }
            className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
          >
            <Tag className="h-3 w-3" />
            <span>Tag</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void runRepoMutation(repoPath, `Cherry-picking ${commitDetail.shortOid}…`, () =>
                ipc.cherryPick(repoPath, commitDetail.oid),
              )
            }
            className="rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
          >
            Cherry-pick
          </button>
          <button
            type="button"
            title="Copy full SHA"
            onClick={() => void navigator.clipboard?.writeText(commitDetail.oid)}
            className="rounded-[4px] border p-1 hover:bg-white/5"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Split body: changed files list + diff viewer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className="w-64 shrink-0 overflow-y-auto border-r"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div
            className="border-b px-2.5 py-1.5 text-[11px] font-medium"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
          >
            Changed files ({commitDetail.files.length})
          </div>
          <div className="p-1">
            {commitDetail.files.map((file) => {
              const active = selectedCommitFile === file.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => void selectCommitFile(repoPath, file.path)}
                  className="flex w-full items-center justify-between gap-2 rounded-[4px] px-2 py-1 text-left text-xs"
                  style={{
                    backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                    color: active ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="font-mono-tabular w-3 shrink-0 text-[11px] font-semibold"
                      style={{ color: statusBadgeColor(file.status) }}
                    >
                      {file.status}
                    </span>
                    <span className="truncate">{file.path}</span>
                  </span>
                  <span className="font-mono-tabular shrink-0 text-[10.5px]" style={{ color: "var(--ink-muted)" }}>
                    +{file.additions} -{file.deletions}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <DiffViewer
          diff={commitFileDiff}
          diffMode={diffMode}
          onChangeDiffMode={setDiffMode}
          ignoreWhitespace={ignoreWhitespace}
          onToggleWhitespace={toggleIgnoreWhitespace}
          repoPath={repoPath}
          commitOid={commitDetail.oid}
        />
      </div>
    </div>
  );
}
