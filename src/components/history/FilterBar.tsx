import { RefreshCw, Search, X } from "lucide-react";
import { BranchPicker } from "@/components/history/BranchPicker";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { RepoSummary } from "@/types/ipc";

interface FilterBarProps {
  repo: RepoSummary;
}

export function FilterBar({ repo }: FilterBarProps) {
  const { graphQuery, setGraphQuery, loadGraph, loadingGraph } = useGitDataStore();

  const applyAndRefresh = (patch: Partial<typeof graphQuery>) => {
    setGraphQuery(patch);
    void loadGraph(repo.path);
  };

  return (
    <div
      className="flex h-10 shrink-0 items-center gap-2 border-b px-3 select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-[4px] border px-2 py-1"
        style={{
          backgroundColor: "var(--bg-input)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--ink-muted)" }} />
        <input
          type="text"
          value={graphQuery.search ?? ""}
          onChange={(e) => applyAndRefresh({ search: e.target.value })}
          placeholder="Search message, author, SHA…"
          className="w-full bg-transparent text-xs outline-none"
          style={{ color: "var(--ink-primary)" }}
        />
        {graphQuery.search && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => applyAndRefresh({ search: "" })}
            className="rounded p-0.5 hover:bg-white/10"
            style={{ color: "var(--ink-muted)" }}
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      <input
        type="text"
        value={graphQuery.pathFilter ?? ""}
        onChange={(e) => applyAndRefresh({ pathFilter: e.target.value })}
        placeholder="Filter path…"
        title="Filter commits touching path prefix"
        className="font-mono-tabular hidden w-36 rounded-[4px] border px-2 py-1 text-xs md:block"
        style={{
          backgroundColor: "var(--bg-input)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-primary)",
        }}
      />

      <BranchPicker
        value={graphQuery.branch ?? null}
        branches={[...repo.localBranches, ...repo.remoteBranches]}
        onChange={(branch) => applyAndRefresh({ branch })}
      />

      <div
        className="flex overflow-hidden rounded-[4px] border text-[11px]"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <button
          type="button"
          onClick={() => applyAndRefresh({ sortByDate: false })}
          className="px-2 py-1"
          style={{
            backgroundColor: !graphQuery.sortByDate ? "var(--bg-elevated)" : "transparent",
            color: !graphQuery.sortByDate ? "var(--ink-primary)" : "var(--ink-secondary)",
          }}
        >
          Topo
        </button>
        <button
          type="button"
          onClick={() => applyAndRefresh({ sortByDate: true })}
          className="border-l px-2 py-1"
          style={{
            borderColor: "var(--border-hairline)",
            backgroundColor: graphQuery.sortByDate ? "var(--bg-elevated)" : "transparent",
            color: graphQuery.sortByDate ? "var(--ink-primary)" : "var(--ink-secondary)",
          }}
        >
          Date
        </button>
      </div>

      <button
        type="button"
        onClick={() => void loadGraph(repo.path)}
        title="Refresh history graph"
        aria-label="Refresh history graph"
        className="flex h-7 w-7 items-center justify-center rounded-[4px] border"
        style={{
          borderColor: "var(--border-hairline)",
          color: "var(--ink-secondary)",
        }}
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loadingGraph ? "animate-spin" : ""}`} />
      </button>
    </div>
  );
}
