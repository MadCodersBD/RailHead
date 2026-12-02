import type { RepoSummary, ViewId } from "@/types/ipc";

interface PhasePlaceholderViewProps {
  view: ViewId;
  repo: RepoSummary;
}

const VIEW_META: Record<
  ViewId,
  { title: string; phase: string; summary: string }
> = {
  history: {
    title: "Commit History & Rail Graph",
    phase: "Phase 2",
    summary:
      "Deterministic Rust DAG lane layout, virtualized commit rows, inline CI status pips, and commit diff inspector.",
  },
  changes: {
    title: "Working Tree Changes",
    phase: "Phase 2",
    summary:
      "Staged & unstaged file trees, unified/split syntax diffs, hunk & line-level staging, and commit composer.",
  },
  actions: {
    title: "CI/CD Action Workflows",
    phase: "Phase 4",
    summary:
      "GitHub Actions run list, live ANSI job logs, dynamic workflow_dispatch runner, and YAML pipeline inspector.",
  },
  releases: {
    title: "Releases & Packages",
    phase: "Phase 4",
    summary:
      "SemVer tag assistant, GitHub Release notes composer, binary asset uploads, GHCR packages, and CI publish triggers.",
  },
  merge: {
    title: "3-Way Merge Conflict Resolver",
    phase: "Phase 3",
    summary:
      "Git index stage 1/2/3 extraction with Ours / Theirs / Base panes and editable per-hunk Result resolution.",
  },
};

export function PhasePlaceholderView({ view, repo }: PhasePlaceholderViewProps) {
  const meta = VIEW_META[view];

  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <div
          className="flex items-start justify-between border-b pb-4"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div>
            <h1 className="text-[15px] font-semibold" style={{ color: "var(--ink-primary)" }}>
              {meta.title}
            </h1>
            <p className="mt-1 text-[13px]" style={{ color: "var(--ink-secondary)" }}>
              {meta.summary}
            </p>
          </div>
          <span
            className="font-mono-tabular shrink-0 rounded-[4px] border px-2 py-0.5 text-[11px]"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
              color: "var(--accent-primary)",
            }}
          >
            Scheduled: {meta.phase}
          </span>
        </div>

        <div
          className="grid grid-cols-2 gap-px overflow-hidden rounded-[6px] border sm:grid-cols-4"
          style={{
            backgroundColor: "var(--border-hairline)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <div className="p-3" style={{ backgroundColor: "var(--bg-surface)" }}>
            <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              HEAD
            </div>
            <div className="font-mono-tabular mt-1 truncate text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              {repo.isDetached
                ? repo.headOid?.slice(0, 7) ?? "detached"
                : repo.headBranch ?? "unborn"}
            </div>
          </div>

          <div className="p-3" style={{ backgroundColor: "var(--bg-surface)" }}>
            <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              Staged / Unstaged
            </div>
            <div className="font-mono-tabular mt-1 text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              {repo.stagedCount} / {repo.unstagedCount}
            </div>
          </div>

          <div className="p-3" style={{ backgroundColor: "var(--bg-surface)" }}>
            <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              Untracked / Conflicts
            </div>
            <div
              className="font-mono-tabular mt-1 text-xs font-semibold"
              style={{
                color: repo.conflictedCount > 0 ? "var(--sem-removed)" : "var(--ink-primary)",
              }}
            >
              {repo.untrackedCount} / {repo.conflictedCount}
            </div>
          </div>

          <div className="p-3" style={{ backgroundColor: "var(--bg-surface)" }}>
            <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              Branches / Tags
            </div>
            <div className="font-mono-tabular mt-1 text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              {repo.localBranches.length} / {repo.tags.length}
            </div>
          </div>
        </div>

        <div
          className="rounded-[6px] border p-3.5 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-hairline)",
            color: "var(--ink-secondary)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Repository path:{" "}
              <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
                {repo.path}
              </span>
            </span>
            <span>
              Remotes:{" "}
              <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
                {repo.remotes.map((r) => r.name).join(", ") || "none"}
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
